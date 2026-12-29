import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {useMemo,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {streetLine} from '../../../src/data/placeContinuity';
import {setStudioPlan} from '../../../src/data/studioStore';
import {pointUrl} from '../../../src/data/travelStudio';
import {venueUpdates,updateVenue} from '../../../src/data/venueUpdate';
import {useStudio,message} from './context';
import './venue-review.css';

export function VenueReview(){
  const {places,studio,plan,note,notify,busy,selectDay,foldDay,go}=useStudio();
  const [selection,pick]=useState(''),[saving,save]=useState(false),[error,report]=useState('');
  const updates=useMemo(()=>venueUpdates(plan,studio,places),[plan,studio,places]);
  if(!updates.length)return null;
  const selected=updates.find(v=>v.token===selection);
  const close=()=>{if(!saving){pick('');report('')}};
  const submit=async()=>{
    if(!selected||saving||busy||selected.blocked)return;
    save(true);
    try{
      await setStudioPlan(note,(current,s)=>{updateVenue(current,s,selected.token)});
      const day=plan?.days[selected.day];
      const stop=selected.items.find(i=>i.journey?.mode==='visit');
      if(day)foldDay('schedule/'+day.id,false);
      pick('');selectDay(selected.day);go('schedule');
      // A saved tab scroll position must not hide the stop just revised.
      if(day&&stop)requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const row=document.getElementById('qds-agenda-'+day.id)?.querySelector('[data-stop="'+CSS.escape(stop.id)+'"]');
        row?.scrollIntoView({block:'center',behavior:'instant'});
      }));
      notify('已更新第 '+(selected.day+1)+' 天的 '+selected.items.length+' 项安排。请复核步行时间。');
    }catch(e){report(message(e))}finally{save(false)}
  };
  return <div className="qds-venue-changes">
    {updates.map(v=><button type="button" key={v.token} onClick={()=>{report('');pick(v.token)}}>
      <Icon name={placeIcon(v.next.kind,v.next.name)} size={16}/><span>第 {v.day+1} 天的 {v.next.name} 有不同地址</span><b>核对地址</b><Icon name="chevron-right" size={14}/>
    </button>)}
    {selected&&<ModalDialog aria-label="核对地址" className="qds-modal qds-address-review" onDismiss={close} dismissOnBackdrop>
      <header><strong>核对 {selected.next.name} 的地址</strong><DialogCloseButton onClick={close} label="关闭地址核对"/></header>
      <div className="qds-dialog-scroll">
        <div className="qds-address-pair">
          {[selected.prior,selected.next].map((p,i)=><div key={p.key}>
            <small>{i?'新查到的地址':'行程中的地址'}</small>
            <a href={pointUrl(p.point)} target="_blank" rel="noreferrer">{streetLine(p.profile.address)||p.profile.address} <Icon name="external" size={12}/></a>
            <div>{p.sources.filter(s=>/^https:\/\//.test(s[2])).slice(0,2).map(s=>
              <a key={s[2]} target="_blank" rel="noreferrer" href={s[2]}>{s[1]} ↗</a>)}</div>
          </div>)}
        </div>
        {selected.next.profile.tips&&<p>{selected.next.profile.tips}</p>}
        <h3>第 {selected.day+1} 天 · 一起更新 {selected.items.length} 项</h3>
        {selected.items.map(item=><div key={item.id} className="qds-address-stop">
          <time>{item.visitTime?.start}</time><span>{item.title}</span>
          {item.journey?.mode==='walk'&&<small>复核步行时间</small>}
        </div>)}
        <p>{selected.blocked?'涉及预订、锁定安排或固定班次，请逐项核对。':'只更新地点、配图和路线。原时间和费用保留，营业状态和步行时长仍需确认。'}</p>
        {error&&<p role="alert">{error}</p>}
      </div>
      <footer><button type="button" className="qds-action" onClick={close} disabled={saving}>保留原地址</button>
        <button type="button" className="qr-primary-action" onClick={()=>void submit()} disabled={saving||busy||selected.blocked}>采用新地址</button></footer>
    </ModalDialog>}
  </div>;
}
