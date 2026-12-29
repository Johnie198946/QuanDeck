import {ChatAgent} from '../../src/components/chat/ChatAgent';
import type {ReactNode} from 'react';
import {ReplyAgent} from '../../src/components/ui/ReplyAgent';
import {ChatQuoteBlock} from './ChatPassageAsk';
import {resultExcerpt} from '../../src/data/resultExcerpt';
import './project-analysis-chat.css';

// A short, readable preview of the exact working copy. The task input
// carries the complete text, including formatting.
export function ChatRevisionQuote({text,onRemove}:{text:string;onRemove?:()=>void}){
  return <ChatQuoteBlock quote={{source:'user',text:'我的修改 · 全文 '+text.length+' 字\n'+resultExcerpt(text,58)}} onRemove={onRemove}/>;
}

// Notes and project conversations use the same message layout. Each keeps
// its own content renderer, attachment scope and send command.
export function ChatUserMessage({children,sourceId,before,after}:{
  children:ReactNode;sourceId:string;before?:ReactNode;after?:ReactNode;
}) {
  return <article className="qpc-user" aria-label="你的消息" data-quote-id={sourceId} data-quote-source="user">
    <span className="qpc-user-icon" aria-hidden="true">我</span>
    <div className="qpc-user-content">{before}<p data-qpc-passage>{children}</p>{after}</div>
  </article>;
}

export function ChatAssistantMessage({children,sourceId,revision,label='项目助手',avatar}:{
  children:ReactNode;sourceId?:string;revision?:number;label?:string;avatar?:ReactNode;
}){
  return <article className="qpc-assistant" aria-label={label} data-quote-id={sourceId}
    data-quote-source={revision===undefined?'assistant':'analysis'} data-quote-revision={revision}>
    <span className="qpc-agent-mark" data-agent="true"><ChatAgent author={label}>{avatar??<ReplyAgent/>}</ChatAgent></span><div>{children}</div>
  </article>;
}
