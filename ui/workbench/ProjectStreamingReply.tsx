import {locatedValues,linkReferenceValues} from '../../src/data/projectReferenceLines';
import { memo, useContext, useLayoutEffect, useRef, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Icon } from '../../src/components/ui/Icon';
import type { ProjectChatTurn } from './projectChatStore';
import { streamingMarkdownPreview } from '../../src/components/ui/ai/streamPacing';
import { StreamingResponse, useVisibleReply } from '../../src/components/ui/ai/StreamingResponse';
import { LiveInk } from '../../src/components/ui/ai/LiveInk';
import { rehypeStreamWords } from '../../src/components/ui/ai/streamWords';
import './project-streaming-reply.css';

import { CopyAction, RetryAction } from '../../src/components/ui/ai/ResponseActions';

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

type SourceLinks={references?:ProjectChatTurn['references'];onReference?:(index:number)=>void};
const ReplyMarkdown = memo(function ReplyMarkdown({ text, partial,references,onReference }: { text: string; partial: boolean }&SourceLinks) {
  const ink=useContext(LiveInk);
  const links=!partial&&references&&onReference?locatedValues(text,references):[];
  const components:Components=links.length?{...markdownComponents,mark:({node,children})=>{
    const i=Number(node?.properties['data-source-index']);
    return Number.isInteger(i)&&references?.[i]?<button type="button" className="qdt-number"
      title={'对照原文 · '+references[i].title} onClick={()=>onReference?.(i)}>{children}</button>:<mark>{children}</mark>;
  }}:markdownComponents;
  return <div className="qpc-markdown" data-qpc-passage>
    <ReactMarkdown skipHtml rehypePlugins={links.length?[linkReferenceValues(links)]:ink?[rehypeStreamWords]:[]} remarkPlugins={[remarkGfm]} components={components}>{partial ? streamingMarkdownPreview(text) : text}</ReactMarkdown>
  </div>;
});

export function ProjectStreamingReply({ text, active, stopped, paused, animateOnMount, feedback, onFeedback, onRetry, busy, onVisible, onGrow, onCollect, collected, children,references,onReference }: SourceLinks & {
  text: string; active: boolean; stopped: boolean; paused: boolean; animateOnMount:boolean;
  feedback?: ProjectChatTurn['feedback']; onFeedback: (vote: 'up' | 'down' | null) => void; onRetry?: () => void;
  busy: boolean; onVisible: (text: string) => void; onGrow: () => void; children?: ReactNode; onCollect?: (trigger:HTMLButtonElement)=>void; collected?:boolean;
}) {
  const receivedDelta=useRef(false);
  // Live provider updates appear immediately. Only a newly returned, single-shot reply needs pacing.
  const singleShot=animateOnMount && !active && !stopped && !receivedDelta.current;
  const display=useVisibleReply(text,singleShot,paused);
  const moving=!stopped && (active || display.length<text.length);
  useLayoutEffect(()=>{
    if(active && text)receivedDelta.current=true;
    onVisible(display);
  },[active,text,display,onVisible]);
  const grow=useRef(onGrow);
  grow.current=onGrow;
  useLayoutEffect(()=>{grow.current();},[display,moving]);

  return <div className="qpc-stream" data-slot="streaming-response" data-fresh={animateOnMount || undefined} data-status={stopped ? 'stopped' : moving ? 'streaming' : 'done'} aria-busy={moving}>
    {display && <StreamingResponse className="qpc-stream-body" active={moving} text={display}>
      <ReplyMarkdown text={display} partial={moving} references={references} onReference={onReference}/>
    </StreamingResponse>}
    {!moving && children}
    {!moving && display && <div className="qpc-answer-actions" data-slot="streaming-response-actions" role="group" aria-label="回复操作">
      {onCollect&&<button type="button" className="qpc-collect" aria-pressed={collected??false} onClick={event=>onCollect(event.currentTarget)}>
        <Icon name="bookmark" size={15}/>{collected?'已收藏':'收藏'}
      </button>}
      <CopyAction value={() => display} label="复制回复"/>
      {onRetry&&<RetryAction disabled={busy} onRetry={onRetry}/>}
      {!stopped && (['up', 'down'] as const).map(vote => {
        const label = vote === 'up' ? '有帮助' : '没有帮助';
        return <button type="button" key={vote} title={label} aria-label={label} disabled={busy} aria-pressed={feedback === vote}
          onClick={() => onFeedback(feedback === vote ? null : vote)}><Icon name={vote === 'up' ? 'thumb-up' : 'thumb-down'} size={14}/></button>;
      })}
    </div>}
  </div>;
}
