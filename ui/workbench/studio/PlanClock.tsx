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
