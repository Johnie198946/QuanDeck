import {type ToolCall,type ChatReply,sourceTypes} from './catalog';

/** Preserve what [n] refers to when a reply leaves the conversation. */
export function answerDraft(reply:ChatReply){
  const refs=[...new Set(Array.from(reply.answer.matchAll(/\[(\d{1,3})\](?!\()/g),m=>Number(m[1])))];
  const sources=refs.sort((a,b)=>a-b).flatMap(n=>{
    const row=reply.citations[n-1];
    if(!row)return [];
    return ['['+n+'] '+[sourceTypes[row.kind],row.projectName!==row.title&&row.projectName,row.title,row.date].filter(Boolean).join(' · ')];
  });
  return sources.length?reply.answer+'\n\n参考来源\n'+sources.join('\n'):reply.answer;
}
export function attachDraft(reply:ChatReply,call?:ToolCall):ChatReply{
  if(!call||!reply.citations.length)return reply;
  const next={...call,text:answerDraft(reply)};
  if(call.tool==='note'&&!next.title&&reply.query?.kind==='summary')
    next.title=[reply.query.period?.start,'工作总结'].filter(Boolean).join(' ');
  return {...reply,calls:[next,...reply.calls.filter(c=>c.tool!==call.tool)]};
}
