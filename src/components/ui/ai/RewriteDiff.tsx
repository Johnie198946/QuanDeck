import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Icon} from '../Icon';
import {reviewedText,rewriteParts,type RewritePart} from './rewriteParts';
import './rewrite-diff.css';

type TextPair={original:string;suggestion:string};
type Review=TextPair & {answerVisible?:boolean;busy:boolean;onApply:(text:string)=>void};

function RewriteDiff({parts,active,decisions,compact,onPick}:{
  parts:RewritePart[];active?:number;decisions:readonly (boolean|undefined)[];
  compact:boolean;onPick:(edit:number)=>void;
}) {
  const viewport=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const root=viewport.current;
    const mark=root?.querySelector<HTMLElement>('[data-current=true]');
    if (!root||!mark) return;
    // Keep the outer editor and its scroll position untouched.
    const top=mark.getBoundingClientRect().top-root.getBoundingClientRect().top;
    if (top<0||top+mark.offsetHeight>root.clientHeight) root.scrollTop+=top-12;
  },[active,compact]);
  return <div className="qd-rewrite-copy" ref={viewport} data-compact={compact||undefined}>
    {parts.map(({before,after,edit},i)=>{
      if(edit===undefined) return compact?null:before;
      if(decisions[edit]!==undefined) return compact?null:decisions[edit]?after:before;
      if(compact) return <button type="button" key={i} className="qd-rewrite-change"
        aria-label={'核对第 '+(edit+1)+' 处修改，'+after} data-current={edit===active}
        aria-pressed={edit===active} onClick={()=>onPick(edit)}>{after}</button>;
      // Empty marks identify a deletion without inserting text in the copy.
      return <mark key={i} data-current={edit===active} className="qd-rewrite-change"
        title={after?undefined:'建议删除此处文字'}>{after}</mark>;
    })}
  </div>;
}

function ReviewChanges({original,suggestion,answerVisible=false,busy,onApply}:Review) {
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
  // The rendered answer supplies context. Keep the sentence for deletions
  // and ambiguous edits, and show the actual combined result before saving.
  const compact=useMemo(()=>answerVisible && parts.every(({after,edit})=>edit===undefined ||
    after.trim() && suggestion.indexOf(after)===suggestion.lastIndexOf(after)),[answerVisible,parts,suggestion]);
  const showCopy=!answerVisible || (done?text!==suggestion && text!==original:parts.length>1);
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
    {showCopy && <RewriteDiff parts={parts} active={done?undefined:active} decisions={decisions}
      compact={compact&&!done} onPick={focus}/>}
    <div className="qd-rewrite-actions" ref={controls}>
      <div className="qd-rewrite-nav">
        {pending.length>1 && <button type="button" aria-label="上一处修改" onClick={()=>move(-1)}><Icon name="chevron-left" size={15}/></button>}
        <span role="status">{done ? text===original?'已保留原文':'已核对' : <>
          {active+1} / {edits.length}
          {!edits[active].after?' · 删除此处':!showCopy?' · 整段修改':
            <span className="sr-only">，建议改为{edits[active].after}</span>}
        </>}</span>
        {pending.length>1 && <button type="button" aria-label="下一处修改" onClick={()=>move(1)}><Icon name="chevron-right" size={15}/></button>}
      </div>
      <button type="button" aria-label="撤销上次选择" title="撤销上次选择" disabled={!history.length||busy}
        data-default={done?true:undefined} onClick={()=>{
          moveFocus.current=true;
          focus(history[history.length-1].index);
          save(history.slice(0,-1));
        }}><Icon name="undo" size={15}/></button>
      <div className="qd-rewrite-options">
        {done ? <button type="button" className="qd-rewrite-apply" disabled={busy||!text.trim()||text===original}
          onClick={()=>onApply(text)}>用核对结果替换</button> : <>
          <button type="button" disabled={busy} onClick={()=>choose(false)}>保留原文</button>
          <button type="button" data-default disabled={busy} onClick={()=>choose(true)}>采用建议</button>
        </>}
      </div>
    </div>
  </div>;
}

export function RewriteReview(props:Review) {
  if (!props.suggestion||props.original===props.suggestion) return null;
  return <ReviewChanges key={JSON.stringify([props.original,props.suggestion])} {...props}/>;
}
