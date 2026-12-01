import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Icon } from '../../src/components/ui/Icon';
import type { ProjectChatTurn } from './projectChatStore';
import { nextReplyChunk, replyWordEnds, streamingMarkdownPreview } from './projectReplyPacing';
import './project-streaming-reply.css';

const reducedMotion = () => document.documentElement.dataset.motion === 'reduced' ||
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function CopyAction({ value, label }: { value: () => string; label: string }) {
  const [state, setState] = useState<'ready' | 'copied' | 'error'>('ready');
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value());
      setState('copied');
    } catch { setState('error'); }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('ready'), 1600);
  }
  return <><button type="button" title={label} aria-label={label} onClick={copy}>
    <Icon name={state === 'copied' ? 'check' : 'copy'} size={14}/>
  </button>{state !== 'ready' && <small role="status">{state === 'copied' ? '已复制' : '复制失败'}</small>}</>;
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const pre = useRef<HTMLPreElement>(null);
  return <div className="qpc-code-block"><div className="qpc-code-tools">
    <CopyAction label="复制代码" value={() => pre.current?.textContent ?? ''}/>
  </div><pre ref={pre}>{children}</pre></div>;
}
const markdownComponents: Components = {
  pre: CodeBlock,
  img: ({ alt }) => <span>{alt || '图片'}</span>,
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
};

const ReplyMarkdown = memo(function ReplyMarkdown({ text, partial }: { text: string; partial: boolean }) {
  return <div className="qpc-markdown" data-qpc-passage>
    <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={markdownComponents}>{partial ? streamingMarkdownPreview(text) : text}</ReactMarkdown>
  </div>;
});

export function ProjectStreamingReply({ text, active, stopped, paused, animateOnMount, feedback, onFeedback, onRetry, busy, onVisible, onGrow, onCollect, collected, children }: {
  text: string; active: boolean; stopped: boolean; paused: boolean; animateOnMount:boolean;
  feedback?: ProjectChatTurn['feedback']; onFeedback: (vote: 'up' | 'down' | null) => void; onRetry?: () => void;
  busy: boolean; onVisible: (text: string) => void; onGrow: () => void; children?: ReactNode; onCollect?: (trigger:HTMLButtonElement)=>void; collected?:boolean;
}) {
  const receivedDelta=useRef(false);
  const [fallback,setFallback]=useState('');
  const latestText=useRef(text);
  const segments=useMemo(()=>replyWordEnds(text),[text]);
  // Live provider updates appear immediately. Only a newly returned, single-shot reply needs pacing.
  const singleShot=animateOnMount && !active && !stopped && !receivedDelta.current;
  const display=singleShot && text.startsWith(fallback) ? fallback : text;
  const moving=!stopped && (active || display.length<text.length);
  useLayoutEffect(()=>{
    latestText.current=text;
    if(active && text)receivedDelta.current=true;
    onVisible(display);
  },[active,text,display,onVisible]);
  useEffect(()=>{
    if(!singleShot || paused || fallback.length>=text.length)return;
    if(reducedMotion() || document.hidden){setFallback(text);return;}
    const chunk=nextReplyChunk(text,segments,fallback.length);
    const timer=window.setTimeout(()=>{
      if(latestText.current===text)setFallback(text.slice(0,chunk.end));
    },Math.min(70,chunk.delay));
    return ()=>window.clearTimeout(timer);
  },[singleShot,paused,fallback,text,segments]);
  const grow=useRef(onGrow);
  grow.current=onGrow;
  useLayoutEffect(()=>{grow.current();},[display,moving]);

  return <div className="qpc-stream" data-slot="streaming-response" data-fresh={animateOnMount || undefined} data-status={stopped ? 'stopped' : moving ? 'streaming' : 'done'} aria-busy={moving}>
    {display && <div className="qpc-stream-body">
      <ReplyMarkdown text={display} partial={moving}/>
    </div>}
    {!moving && children}
    {!moving && display && <div className="qpc-answer-actions" role="group" aria-label="回复操作">
      {onCollect&&<button type="button" className="qpc-collect" aria-pressed={collected??false} onClick={event=>onCollect(event.currentTarget)}>
        <Icon name="bookmark" size={15}/>{collected?'已收藏':'收藏'}
      </button>}
      <CopyAction value={() => display} label="复制回复"/>
      {onRetry&&<button type="button" title="重新生成" aria-label="重新生成" disabled={busy} onClick={onRetry}><Icon name="refresh" size={14}/></button>}
      {!stopped && (['up', 'down'] as const).map(vote => {
        const label = vote === 'up' ? '有帮助' : '没有帮助';
        return <button type="button" key={vote} title={label} aria-label={label} disabled={busy} aria-pressed={feedback === vote}
          onClick={() => onFeedback(feedback === vote ? null : vote)}><Icon name={vote === 'up' ? 'thumb-up' : 'thumb-down'} size={14}/></button>;
      })}
    </div>}
  </div>;
}
