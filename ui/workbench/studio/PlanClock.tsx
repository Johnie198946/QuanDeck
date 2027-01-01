import {useId,useRef,useState} from 'react';
import {ReviewTimePicker} from '../ReviewTimePicker';
import {Icon} from '../../../src/components/ui/Icon';
import {clockLabel,clockMinutes,enteredClock} from '../../../src/data/travelTime';

export function PlanClock({label,value,change,disabled=false}:{
  label:string;value:string;change:(value:string)=>void;disabled?:boolean
}){
  const id=useId(),button=useRef<HTMLButtonElement>(null);
  const [opened,open]=useState(false);
  const parsed=enteredClock(value);
  return <div className="qds-clock">
    <label htmlFor={id}>{label}</label>
    <div>
      <input id={id} type="text" placeholder="HH:MM" autoComplete="off" aria-label={label}
        value={value} disabled={disabled} maxLength={5} aria-invalid={!!value&&!parsed}
        onFocus={e=>e.currentTarget.select()}
        onChange={e=>change(e.target.value)}
        onBlur={()=>{if(parsed&&parsed!==value)change(parsed)}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return;
          if(e.key==='Enter'){e.preventDefault();if(parsed)e.currentTarget.blur();return}
          if(parsed&&(e.key==='ArrowUp'||e.key==='ArrowDown')){
            e.preventDefault();
            const next=clockMinutes(parsed)+(e.key==='ArrowUp'?1:-1)*(e.shiftKey?15:1);
            if(next>=0&&next<1440)change(clockLabel(next));
          }
        }}/>
      <button type="button" ref={button} aria-label={'选择'+label} disabled={disabled} aria-haspopup="dialog"
        onClick={()=>open(true)}><Icon name="clock" size={15}/></button>
    </div>
    {opened&&button.current&&<ReviewTimePicker anchor={button.current} value={parsed} allowClear={false} onApply={change} onClose={()=>open(false)}/>}
  </div>;
}

const lengths=[30,60,90,120];
export function VisitTime({value,minutes,onStart,onDuration}:{
  value:string;minutes:number;onStart:(v:string)=>void;onDuration:(v:number)=>void
}){
  const start=enteredClock(value),until=clockMinutes(start)+minutes;
  const valid=!!start&&Number.isInteger(minutes)&&minutes>0&&until<1440;
  const selected=lengths.indexOf(minutes);
  return <div className="qds-stay-time" role="group" aria-label="停留时段">
    <div className="qds-time-span">
      <PlanClock label="开始时间" value={value} change={onStart}/>
      <div className="qds-minute-count">
        <span>停留 · 分钟</span>
        <div>
          <button type="button" aria-label="减少 15 分钟" disabled={minutes<=15} onClick={()=>onDuration(minutes-15)}>−</button>
          <input aria-label="停留分钟" type="number" min={1} max={1439} value={minutes||''}
            onFocus={e=>e.currentTarget.select()} onChange={e=>onDuration(Number(e.target.value))}
            onKeyDown={e=>{
              if(!e.shiftKey||!['ArrowDown','ArrowUp'].includes(e.key))return;
              e.preventDefault();
              const next=minutes+(e.key==='ArrowUp'?15:-15);
              if(next>=1&&next<1440)onDuration(next);
            }}/>
          <button type="button" aria-label="增加 15 分钟" disabled={minutes>1424||!!start&&until+15>=1440} onClick={()=>onDuration(minutes+15)}>+</button>
        </div>
      </div>
      <div className="qds-leave-time"><span>预计结束</span>
        <output aria-live="polite" aria-label="预计结束时间"><time key={valid?until:'-'}>{valid?clockLabel(until):'—'}</time></output>
      </div>
    </div>
    <div className="qds-stay-length" role="group" aria-label="快速选择停留时长">
      <i aria-hidden="true" style={{transform:'translateX('+Math.max(selected,0)*100+'%)',opacity:selected<0?0:1}}/>
      {lengths.map(length=><button key={length} type="button" aria-pressed={length===minutes}
        onClick={()=>onDuration(length)}>{length%60===0?length/60+' 小时':length+' 分钟'}</button>)}
    </div>
  </div>;
}
