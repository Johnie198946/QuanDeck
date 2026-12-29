import { InlineAiStatus } from '../../src/components/ui/ai/InlineAiStatus';
import { StreamingResponse } from '../../src/components/ui/ai/StreamingResponse';
import { ResultMarkdown } from '../../src/components/results/ResultDocument';
import { streamingMarkdownPreview } from '../../src/components/ui/ai/streamPacing';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { ReplyAgent } from '../../src/components/ui/ReplyAgent';
import { briefRequest, engineDescription, type AnalysisEngine } from './analysisRecord';
import './analysis-process-card.css';

interface ProcessProps {
  engine?:AnalysisEngine;
  request?: string;
  title: ReactNode;
  steps: string[];
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}
export function ProcessCard({engine,request, title, steps, actions, children, className = ''}: ProcessProps) {
  const id = useId();
  return <section className={'qpa-process-card ' + className} aria-labelledby={id}>
    {request && <div className="qpa-process-request"><span aria-hidden="true"><Icon name="user" size={15}/></span><strong>{request}</strong></div>}
    <div className="qpa-process-content">
      <span className="qpa-process-mark"><ReplyAgent pending={engine!=='local'&&engine!=='browser'}/></span>
      <div className="qpa-process-line"><h2 id={id}>{title}</h2>{actions}</div>
      <ol className="qpa-process-steps">{steps.map((step,index)=><li key={index}>{step}</li>)}</ol>
      {children}
    </div>
  </section>;
}

export function inputStep(inputs: string[]) {
  return inputs.length ? '已接收' + inputs.join('、') : '已接收项目资料';
}

interface OutputProps {
  text: string;
  onCancel: () => void;
  onSkip: () => void;
  error: string;
  onUse?: () => void;
  onLocal?: () => void;
  engine: AnalysisEngine;
  phase: 'request' | 'received' | 'saving' | 'stopping';
  inputs: string[];
  request?: string;
}
export function AnalysisOutput({text,onCancel,onSkip,error,onUse,onLocal,engine,phase,inputs,request}: OutputProps) {
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = scroll.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [text]);
  const steps = [inputStep(inputs)];
  if (phase === 'received' || phase === 'saving') {
    steps.push(engine === 'local' ? '已在本地生成分析稿' : engineDescription[engine] + ' 已返回分析稿');
  }
  steps.push(phase==='stopping' ? '正在等待停止回执' : error ? '已暂停，等待处理' : phase === 'saving' ? '正在保存到项目笔记' :
    phase === 'received' ? '正在显示分析正文' : engine === 'local' ? '正在本地整理项目资料' :
    text ? '正在接收分析正文' : '正在等待' + engineDescription[engine] + '返回分析稿');
  const actions = <div className="qpa-process-actions">
    {!error && phase === 'received' && engine !== 'browser' &&
      <button type="button" className="qpa-process-skip" aria-label="跳过逐字显示" onClick={onSkip}>跳过</button>}
    <button data-qd-dismiss={!!error || undefined} type="button" className="qpa-process-stop" aria-label={error?'关闭分析稿':'停止生成'} disabled={phase==='stopping' || phase==='saving'} onClick={onCancel}>
      {error ? <Icon name="close" size={14}/> : <span/>}
    </button>
  </div>;
  return <div className="qpa-output qpa-live-generation">
    <ProcessCard engine={engine} request={briefRequest(request)} title={<InlineAiStatus announced state={error?'error':text?'writing':'analyzing'}
      label={error?'分析暂停':phase==='stopping'?'正在停止':phase==='saving'?'正在保存分析':'正在整理分析'}/>} steps={steps} actions={actions}>
      <span className="qpa-process-sr" role="status">{steps[steps.length-1]}</span>
      {error && <div className="qpa-process-error">
        <p role="alert">{error}</p>
        {onUse && <button type="button" onClick={onUse}>追加到当前正文</button>}
        {onLocal && <button type="button" onClick={onLocal}>按输入在本地整理</button>}
      </div>}
    </ProcessCard>
    {text && <div className="qpa-output-text" ref={scroll} aria-label="正在整理的项目分析">
      <StreamingResponse text={text} active={!error && phase!=='stopping' && phase!=='saving'}>
        <ResultMarkdown text={phase==='request'?streamingMarkdownPreview(text):text}/>
      </StreamingResponse>
    </div>}
  </div>;
}
