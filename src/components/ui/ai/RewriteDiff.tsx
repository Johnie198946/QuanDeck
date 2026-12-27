import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Icon} from '../Icon';
import {reviewedText,rewriteParts,type RewritePart} from './rewriteParts';
import './rewrite-diff.css';

type TextPair={original:string;suggestion:string};
type Review=TextPair & {busy:boolean;onApply:(text:string)=>void};

function Markup({parts,active,decisions=[]}:{
  parts:RewritePart[];active?:number;decisions?:readonly (boolean|undefined)[];
}) {
  const viewport=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const root=viewport.current;
    const mark=root?.querySelector<HTMLElement>('[data-current=true]');
    if (!root||!mark) return;
    // Keep the outer editor and its scroll position untouched.
    const top=mark.getBoundingClientRect().top-root.getBoundingClientRect().top;
    if (top<0||top+mark.offsetHeight>root.clientHeight) root.scrollTop+=top-12;
  },[active]);
  return <div className="qd-rewrite-copy" ref={viewport}>
    {parts.map(({before,after,edit},i)=>{
      if(edit===undefined) return before;
      const decision=decisions[edit];
      return <span key={i} data-current={edit===active} className="qd-rewrite-change">
        {decision===undefined?<>{before&&<del>{before}</del>}{after&&<ins>{after}</ins>}</>:decision?after:before}
      </span>;
    })}
  </div>;
}

// The work-note editor already owns each checkbox and the editable replacement.
export function RewriteDiff({original,suggestion}:TextPair) {
  const parts=useMemo(()=>rewriteParts(original,suggestion),[original,suggestion]);
  return <div className="qd-rewrite" role="group" aria-label="修改对比">
    <Markup parts={parts}/>
  </div>;
}

function ReviewChanges({original,suggestion,busy,onApply}:Review) {
  const parts=useMemo(()=>rewriteParts(original,suggestion),[original,suggestion]);
  const edits=parts.filter(part=>part.edit!==undefined);
  const [history,save]=useState<{index:number;accept:boolean}[]>([]);
  const [active,focus]=useState(0);
  const decisions=Array<boolean|undefined>(edits.length).fill(undefined);
  for(const step of history) decisions[step.index]=step.accept;
  const pending=edits.flatMap((_,index)=>decisions[index]===undefined?[index]:[]);
  const index=pending.indexOf(active);
  const done=!pending.length;
  const text=reviewedText(parts,decisions);
  const controls=useRef<HTMLDivElement>(null);
  const moveFocus=useRef(false);
  useLayoutEffect(()=>{
    if(!moveFocus.current) return;
    moveFocus.current=false;
    controls.current?.querySelector<HTMLButtonElement>('[data-default]:enabled')?.focus({preventScroll:true});
  },[history]);
  function move(delta:number) {
    focus(pending[(index+delta+pending.length)%pending.length]);
  }
  function choose(accept:boolean) {
    moveFocus.current=true;
    save([...history,{index:active,accept}]);
    if (pending.length>1) move(1);
  }
  return <div className="qd-rewrite qd-rewrite-review" role="group" aria-label="逐处核对修改"
    onKeyDown={event=>{
      if(pending.length<2 || !['ArrowLeft','ArrowRight'].includes(event.key) ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      move(event.key==='ArrowLeft'?-1:1);
    }}>
    <div className="qd-rewrite-bar">
      <span role="status">{done ? text===original?'已保留原文':'已核对，尚未替换' : '第 '+(active+1)+' 处，共 '+edits.length+' 处'}
        {!done && <span className="sr-only">，原文为{edits[active].before||'空'}，建议改为{edits[active].after||'空'}</span>}
      </span>
      {pending.length>1 && <>
        <button type="button" aria-label="上一处修改" onClick={()=>move(-1)}><Icon name="chevron-left" size={15}/></button>
        <button type="button" aria-label="下一处修改" onClick={()=>move(1)}><Icon name="chevron-right" size={15}/></button>
      </>}
    </div>
    <Markup parts={parts} active={done?undefined:active} decisions={decisions}/>
    <div className="qd-rewrite-actions" ref={controls}>
      <button type="button" aria-label="撤销上次选择" title="撤销上次选择" disabled={!history.length||busy}
        data-default={done?true:undefined} onClick={()=>{
          moveFocus.current=true;
          focus(history[history.length-1].index);
          save(history.slice(0,-1));
        }}><Icon name="undo" size={15}/></button>
      {done ? <button type="button" className="qd-rewrite-apply" disabled={busy||!text.trim()||text===original}
        onClick={()=>onApply(text)}>用核对结果替换</button> : <>
        <button type="button" disabled={busy} onClick={()=>choose(false)}>保留原文</button>
        <button type="button" data-default disabled={busy} onClick={()=>choose(true)}>采用建议</button>
      </>}
    </div>
  </div>;
}

export function RewriteReview(props:Review) {
  const [visited,visit]=useState(false);
  if (!props.suggestion||props.original===props.suggestion) return null;
  return <details className="qd-review-disclosure" onToggle={event=>{if(event.currentTarget.open) visit(true)}}>
    <summary>逐处核对修改</summary>
    {visited && <ReviewChanges key={JSON.stringify([props.original,props.suggestion])} {...props}/>}
  </details>;
}
