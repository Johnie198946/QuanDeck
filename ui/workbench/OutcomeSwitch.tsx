import {Icon,type IconName} from '../../src/components/ui/Icon';
import './outcome-switch.css';

export function OutcomeSwitch<T extends string>({label,options,value,onChange}:{
  label:string;options:readonly {id:T;label:string;icon?:IconName}[];value:T;onChange:(next:T)=>void;
}){
  return <div className="qo-choice" role="group" data-segment-control aria-label={label}>
    {options.map(item=><button key={item.id} type="button" aria-pressed={value===item.id} onClick={()=>onChange(item.id)}>
      {item.icon&&<Icon name={item.icon} size={15}/>}{item.label}
    </button>)}
  </div>;
}
