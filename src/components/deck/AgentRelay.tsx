import type {ReactNode} from 'react';
import {FlowDrop,FlowLens,FlowStrand} from '../projects/FlowArt';
import './agent-relay.css';

type Choice = {id:string;title:string;logo:ReactNode;detail:string;disabled:boolean};

export function AgentRelay({choices, selected, multiple, busy, onToggle}:{
  choices:Choice[];selected:string[];multiple:boolean;busy:boolean;onToggle:(id:string)=>void;
}) {
  const people=choices.map(choice=>({...choice,active:!choice.disabled && selected.includes(choice.id)}));
  const count=people.filter(person=>person.active).length;
  const height=people.length*72;
  return <fieldset className="qd-product-dispatch-choices" disabled={busy}>
    <legend>执行者{multiple && <span aria-live="polite">{count?'已选 '+count+' 位':'可多选'}</span>}</legend>
    <div className="qd-agent-relay qf-routes" data-single={people.length===1||undefined}>
      {people.length>1 && <>
        <svg className="qd-relay-links" viewBox={`0 0 124 ${height}`} preserveAspectRatio="none" aria-hidden="true">
          {people.map(({id,active},index)=><FlowStrand key={id} index={index} vertical={false}
            from={{x:0,y:height/2}} to={{x:124,y:72*(index+.5)}}
            state={active?'selected':'available'} active={active}/>)}
        </svg>
        <span className="qd-relay-origin" aria-hidden="true"><FlowDrop/></span>
      </>}
      <div className="qd-relay-people">
        {people.map(({id,title,logo,detail,disabled,active},index)=>
          <label key={id} data-slot={index} data-disabled={disabled||busy||undefined} data-state={active?'selected':'available'}>
            <input type={multiple?'checkbox':'radio'} name="product-executor" checked={active}
              disabled={disabled} onChange={()=>onToggle(id)}/>
            <FlowLens>{logo}</FlowLens>
            <span className="qd-relay-name"><strong>{title}</strong>{detail && <small>{detail}</small>}</span>
          </label>)}
      </div>
    </div>
  </fieldset>;
}
