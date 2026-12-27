import type {ReactNode} from 'react';
import {Icon} from '../ui/Icon';
import './agent-relay.css';

type Choice = {id:string;title:string;logo:ReactNode;detail:string;disabled:boolean};

export function AgentRelay({choices, selected, multiple, busy, onToggle}:{
  choices:Choice[];selected:string[];multiple:boolean;busy:boolean;onToggle:(id:string)=>void;
}) {
  // Equal grid tracks keep the ends on the centres of the labels, even when
  // a name wraps. Native inputs still handle selection, focus and arrow keys.
  return <fieldset className="qd-product-dispatch-choices" disabled={busy}>
    <legend>执行者</legend>
    <div className="qd-agent-relay">
      {choices.length>1 && <div className="qd-relay-links" aria-hidden="true">
        <span><Icon name="plane" size={18}/></span>
        <svg viewBox={`0 0 72 ${choices.length*48}`} preserveAspectRatio="none" fill="none">
          {choices.map(({id,disabled},index)=>{
            const from=choices.length*24, to=index*48+24;
            const path=`M0 ${from} C36 ${from} 36 ${to} 72 ${to}`;
            const active=!disabled&&selected.includes(id);
            return <g key={id} data-active={active}>
              <path d={path} vectorEffect="non-scaling-stroke"/>
              {active && <path className="qd-relay-pulse" d={path} pathLength="100" strokeLinecap="round"/>}
            </g>;
          })}
        </svg>
      </div>}
      <div className="qd-relay-people">
        {choices.map(({id,title,logo,detail,disabled})=>
          <label key={id} className={selected.includes(id)?'is-selected':undefined}>
            {logo}
            <span className="qd-relay-name"><strong>{title}</strong><small>{detail}</small></span>
            <input type={multiple?'checkbox':'radio'} name="product-executor" checked={selected.includes(id)}
              disabled={disabled} onChange={()=>onToggle(id)}/>
          </label>)}
      </div>
    </div>
  </fieldset>;
}
