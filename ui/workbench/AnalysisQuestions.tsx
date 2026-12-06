import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import { type Brief } from './analysisBrief';
import { useCoverAlbum } from './coverStore';
import './analysis-guide.css';
import { type AnalysisEngine } from './analysisRecord';

const questions = [
  {key:'background', label:'项目背景', question:'这个项目为什么要做？', hint:'写下起因、面向的人，以及已经掌握的信息。'},
  {key:'goal', label:'想做的事', question:'你希望完成什么？', hint:'可以分行写下想做的事情，以及希望交付的成果。'},
  {key:'criteria', label:'验收标准', question:'怎样判断项目做成了？', hint:'写下可以检查的条件，例如数量、质量或截止日期。'},
] as const;

export type { AnalysisEngine } from './analysisRecord';

export function AnalysisQuestions({values,onChange,onClose,onSubmit,engine}:{values:Brief;engine:AnalysisEngine;onChange:(v:Brief)=>void;onClose:()=>void;onSubmit:()=>void}) {
  const landscape = useCoverAlbum()[0]?.url;
  const [index,setIndex]=useState(0);
  const dialog=useRef<HTMLDialogElement>(null), input=useRef<HTMLTextAreaElement>(null);
  const current=questions[index];
  useLayoutEffect(()=>{
    const before=document.activeElement, box=dialog.current;
    box?.showModal();
    return ()=>{box?.close();if(before instanceof HTMLElement && before.isConnected)before.focus({preventScroll:true});};
  },[]);
  useEffect(()=>{input.current?.focus();},[index]);
  const next=()=>{if(!values[current.key].trim())return;if(index===2)onSubmit();else setIndex(index+1);};
  return createPortal(<dialog className="qpa-questions qpa-guide" ref={dialog} aria-labelledby="qpa-question-title" onCancel={e=>{e.preventDefault();onClose();}}>
    <button data-qd-dismiss type="button" className="qpa-guide-close" aria-label="关闭项目引导" onClick={onClose}><Icon name="close" size={16}/></button>
    <form className="qpa-guide-form" onSubmit={e=>{e.preventDefault();next();}}>
      <div className="qpa-guide-fields">
        <span aria-hidden="true" className="qpa-guide-mark"><Icon name="ask-ai" size={21}/></span>
        <h2 id="qpa-question-title">{current.question}</h2>
        <p id="qpa-guide-hint">{current.hint}</p>
        <label htmlFor="qpa-field">{current.label}</label>
        <textarea id="qpa-field" ref={input} rows={4} maxLength={4000} aria-describedby="qpa-guide-hint"
          value={values[current.key]} onChange={e=>onChange({...values,[current.key]:e.target.value})}
          onKeyDown={e=>{if(!e.nativeEvent.isComposing&&(e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();next();}}}/>
        {index===2&&<small>{engine==='desktop'?'将由已连接的 Agent 整理分析稿。':engine==='browser'?'将使用设备上的 AI 整理分析稿。':'本地预览将按你的输入整理草稿，可在笔记中继续编辑。'}</small>}
      </div>
      <div className="qpa-guide-actions">
        <progress value={index+1} max={questions.length} aria-label="项目引导进度"/>
        <div className="qpa-guide-controls">
          <button type="button" className="qpa-guide-back" onClick={()=>index?setIndex(index-1):onClose()}>
            <Icon name="chevron-left" size={15}/>{index?'上一步':'取消'}
          </button>
          <span className="qpa-guide-position">第 {index+1} 步，共 {questions.length} 步</span>
          <button type="submit" className="qpa-guide-next" disabled={!values[current.key].trim()}>{index===2?'生成分析稿':'继续'}</button>
        </div>
      </div>
    </form>
    <div className="qpa-guide-picture" aria-hidden="true"><img src={landscape} alt=""/></div>
  </dialog>,document.body);
}

export { AnalysisOutput } from './AnalysisProcessCard';
