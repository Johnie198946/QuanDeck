import {useRef,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {noteLimit} from '../../../src/data/tripEdits';
import {setStopNote} from '../../../src/data/studioStore';
import type {TripItem} from '../../../src/data/tripPlan';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {message,useStudio} from './context';

// Notes are independent of the service editor. A locked ticket or an old
// timing conflict should never prevent writing down a reminder.
export function StopNote({item,compact=false}:{item:TripItem;compact?:boolean}){
  const {note,notify}=useStudio();
  const [base,start]=useState<KnowledgeNote>();
  const [text,write]=useState(''),[busy,pending]=useState(false),[error,warn]=useState('');
  const trigger=useRef<HTMLButtonElement>(null);
  const close=()=>{
    start(undefined);warn('');
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  };
  const save=async()=>{
    if(busy||!base)return;
    if(text.trim()===(item.travelerNote||'')){close();return}
    pending(true);
    try{
      await setStopNote(base,item.id,text);
      close();
    }catch(e){warn(message(e));notify(message(e),true)}
    finally{pending(false)}
  };
  if(!base)return <button type="button" ref={trigger} className={'qds-stop-note'+(item.travelerNote?' has-note':'')}
    title={item.travelerNote||'加备注'} aria-label={(item.travelerNote?'编辑备注 · ':'添加备注 · ')+item.title}
    onClick={()=>{start(note);write(item.travelerNote||'')}}>
    <Icon name="message" size={13}/>{item.travelerNote?<span>{item.travelerNote}</span>:!compact&&'加备注'}
  </button>;
  return <div className="qds-inline-note" onKeyDown={e=>{
    if(e.nativeEvent.isComposing)return;
    if(e.key==='Escape'||e.key==='Enter'&&(e.metaKey||e.ctrlKey)){
      e.preventDefault();e.stopPropagation();
      if(!busy){if(e.key==='Escape')close();else void save()}
    }
  }}>
    <textarea autoFocus value={text} rows={2} maxLength={noteLimit} aria-label={item.title+'的备注'}
      placeholder="写下提醒或想法…" onFocus={e=>e.currentTarget.setSelectionRange(text.length,text.length)} onChange={e=>write(e.target.value)}/>
    <div className="qds-actions">
      {error&&<span role="alert" className="qds-risk">{error}</span>}
      <button type="button" className="qds-text" onClick={close} disabled={busy}>取消</button>
      <button type="button" className="qr-primary-action" disabled={busy} onClick={()=>void save()}>{!text.trim()&&item.travelerNote?'清除备注':'保存备注'}</button>
    </div>
  </div>;
}
