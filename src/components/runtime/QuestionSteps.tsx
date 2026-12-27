import {useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import type {RuntimeRequest} from '../../integration/desktop';
import {Icon} from '../ui/Icon';
import './question-steps.css';

type Question = NonNullable<RuntimeRequest['questions']>[number];
export function useQuestionDraft(){
  const answers=useState<Record<string,{selected:string[];text:string}>>({});
  const step=useState(0);
  return {answers,step};
}
export type QuestionDraft=ReturnType<typeof useQuestionDraft> & {waiting?:boolean;saved?:boolean};

// Its position reflects the question being read, never Agent progress.
function Route({position,stops}:{position:number;stops?:boolean[]}){
  const path="M6 28 C35 0 55 43 89 23 S125 9 155 16";
  const offsetPath='path("'+path+'")';
  return <span className="qd-question-route" aria-hidden="true">
    <svg width="166" height="42" viewBox="0 0 166 42" fill="none">
        <path d={path} stroke="currentColor" strokeDasharray="2 4" strokeWidth="1.6" strokeLinecap="round" opacity=".38"/>
        <path d={path} pathLength="1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="1" strokeDashoffset={1-position}/>
        <circle cx="6" cy="28" r="3" fill="currentColor"/>
        <circle cx="155" cy="16" r="3.2" stroke="currentColor" strokeWidth="1.5"/>
    </svg>
    {stops&&stops.length>1&&stops.length<=6&&stops.map((done,i)=>
      <i key={i} data-done={done||undefined} style={{offsetPath,offsetDistance:(i+1)*100/(stops.length+1)+'%'}}/>)}
    <span style={{offsetPath,offsetDistance:position*100+'%'}}><Icon name="plane" size={21}/></span>
  </span>;
}

function QuestionHeader({index,count,stops}:{index:number;count:number;stops?:boolean[]}){
  return <header className="qd-question-head">
      <span aria-live="polite">一起梳理{count>1&&<span className="qd-question-count"><b key={index}>{index+1}</b> / {count}</span>}</span>
      <Route position={(index+1)/(count+1)} stops={stops}/>
    </header>;
}

// A plain-text question is already a complete reply. Keep its original
// Markdown and point to the regular composer without creating a new request.
export function WrittenQuestion({children,onWrite}:{children:ReactNode;onWrite:()=>void}){
  return <section className="qd-question-steps qd-written-question">
    <QuestionHeader index={0} count={1}/>
    <div>{children}</div>
    <footer className="qd-question-footer">
      <button type="button" onClick={onWrite}><Icon name="pencil" size={14}/>写下回答</button>
    </footer>
  </section>;
}

type Props={
  questions:Question[]; draft:QuestionDraft; field:(q:Question)=>ReactNode;
  onSkip:()=>void; onAnswer:()=>Promise<unknown>; busy:boolean; error:string; clearError:()=>void;
};
export function QuestionSteps({questions,draft,field,onSkip,onAnswer,busy,error,clearError}:Props){
  const [answers]=draft.answers;
  const [index,select]=draft.step;
  const [direction,setDirection]=useState(1);
  const body=useRef<HTMLDivElement>(null);
  const focusStep=useRef(false);
  const count=questions.length;
  const q=questions[index];
  const answered=(item:Question)=>!!(answers[item.id]?.selected.length||answers[item.id]?.text.trim());
  const stops=questions.map(answered);
  const ready=stops.filter(Boolean).length;
  const last=index===count-1;
  const waiting=busy||draft.waiting;
  // One indicator follows the pointer or keyboard. Never select on hover,
  // and never update React state for pointer motion.
  const point=(target:EventTarget|null)=>{
    const panel=body.current;
    if(!panel)return;
    const row=target instanceof Element?target.closest<HTMLElement>('.qd-runtime-option'):null;
    if(!row||!panel.contains(row)){
      delete panel.dataset.pointing;
      return;
    }
    panel.style.setProperty('--row-top',row.offsetTop+'px');
    panel.style.setProperty('--row-height',row.offsetHeight+'px');
    panel.dataset.pointing='true';
  };
  const move=(next:number)=>{
    clearError();
    focusStep.current=true;
    setDirection(Math.sign(next-index));
    select(next);
  };
  useLayoutEffect(()=>{
    if(!focusStep.current)return;
    focusStep.current=false;
    const panel=body.current;
    const target=panel?.querySelector('input:checked')??panel?.querySelector('input, textarea');
    if(target instanceof HTMLElement)target.focus({preventScroll:true});
    panel?.closest('.qd-question-steps')?.scrollIntoView({block:'nearest'});
  },[index]);
  return <section className="qd-runtime-request qd-question-steps" aria-label="Agent 提问"
    onChange={clearError} onKeyDown={event=>{
      if(event.nativeEvent.isComposing||waiting)return;
      if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)&&ready){
        event.preventDefault();void onAnswer();
      }
    }}>
    <QuestionHeader index={index} count={count} stops={stops}/>
    <div className="qd-question-body" key={q.id} ref={body} data-back={direction<0||undefined} data-free={!q.options?.length||undefined}
      onPointerOver={e=>{if(e.pointerType==='mouse')point(e.target)}}
      onPointerLeave={()=>point(null)} onFocus={e=>point(e.target)} onBlur={()=>point(null)}>
      {field(q)}
    </div>
    {error&&<p className="qd-runtime-error" role="alert">{error}</p>}
    <footer className="qd-question-footer">
      {index>0&&<button type="button" disabled={busy} onClick={()=>move(index-1)}><Icon name="chevron-left" size={15}/>上一题</button>}
      {(!index || !ready) && <button type="button" disabled={waiting} onClick={onSkip} title="跳过这组问题">跳过</button>}
      <div className="qd-question-nav">
        {(ready>0||last)&&<button type="button" className={last?'qd-question-submit':'qd-question-partial'} disabled={waiting||!ready}
          onClick={()=>void onAnswer()} title={ready<count?'只发送已回答的部分':'发送回答'} aria-label="发送回答">
          发送回答{last&&<Icon name="send" size={15}/>}
        </button>}
        {!last&&<button type="button" disabled={busy} className="qd-question-submit" onClick={()=>move(index+1)}>下一题<Icon name="arrow-right" size={15}/></button>}
      </div>
    </footer>
  </section>;
}
