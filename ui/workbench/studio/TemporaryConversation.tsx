import {useLayoutEffect,useRef,useState} from 'react';
import {ChatAgent,useChatRecipient} from '../../../src/components/chat/ChatAgent';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import {Icon} from '../../../src/components/ui/Icon';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {channelNames,type ChatChannel} from '../../../src/data/chat/channels';
import {studioInput} from '../../../src/data/studioIntents';
import {temporarySession} from '../../../src/data/temporaryStore';
import {temporaryOwner,type TemporaryEntry} from '../../../src/data/temporaryConversation';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {WorkScope} from '../../../src/data/workNote';
import {AgentAnswerMarkdown} from '../AgentAnswerMarkdown';
import {ChatComposer,ChatSendButton} from '../ChatComposer';
import {Projects,message} from '../worknote/Projects';
import {ChannelPicker} from './ChannelPicker';
import './temporary-conversation.css';

export function TemporaryConversation({entry,close}:{entry:TemporaryEntry;close:()=>void}){
  const {api,toast}=useWorkdeck();
  const [note,update]=useState<KnowledgeNote>();
  const [session]=useState(()=>temporarySession(update));
  const [selected,pick]=useState<ChatChannel|undefined>(entry.selected);
  const [include,choose]=useState(false),[projects,transfer]=useState(false);
  const [text,edit]=useState(''),[error,warn]=useState(''),[saving,save]=useState(false);
  const [busy,wait]=useState(false),[stopping,stop]=useState(false);
  const input=useRef<HTMLTextAreaElement>(null),thread=useRef<HTMLDivElement>(null);
  const recipient=useChatRecipient(session.id,entry.agentConnectionId);
  const source=include?entry.source:undefined;
  const owner=temporaryOwner(source);
  const combined=source?.kind==='report'&&!owner;
  const committed=session.committed;
  const turns=note?.studio?.turns;
  const disabled=busy||saving||!!text.trim();
  const generation=useRef(0);
  useLayoutEffect(()=>{
    const current=++generation.current;
    window.addEventListener('pagehide',session.end);
    return ()=>{
      window.removeEventListener('pagehide',session.end);
      queueMicrotask(()=>{if(generation.current===current)session.end()});
    };
  },[session]);
  useLayoutEffect(()=>{
    const pane=thread.current;
    if(pane)pane.scrollTop=pane.scrollHeight;
  },[note]);
  function dismiss(){
    if(saving)return;
    session.end();close();
  }
  function send(){
    if(busy||saving||committed||!text.trim())return;
    try{
      const pending=session.send(text,{selected,source},recipient.connection);
      wait(true);edit('');warn('');pick(undefined);
      void pending.finally(()=>{
        wait(false);stop(false);
        if(document.activeElement===document.body)input.current?.focus();
      });
    }catch(e){warn(message(e))}
  }
  async function keep(target?:WorkScope){
    if(disabled)return;
    save(true);warn('');
    try{
      await session.keep(target,()=>api.listProjects());
      close();
      toast(target?'临时问答已保存到项目笔记':'临时问答已保存到帮你记');
    }catch(e){
      if(session.committed){
        transfer(false);
        warn('保存已提交，尚未核对完整记录。请重试核对。');
        return;
      }
      if(projects)throw e;
      warn(message(e));
    }finally{save(false)}
  }
  return <>
    <ModalDialog aria-label="临时问问" aria-describedby="temporary-policy" className="qds-modal qd-temporary"
      onDismiss={dismiss} busy={saving||projects} initialFocus={input}>
      <header className="qt-head">
        <Icon name="message-question" size={20}/><strong>临时问问</strong>
        {committed?<button type="button" className="qds-action" disabled={saving}
          onClick={()=>void keep(committed.owner)}>重试核对</button>:note&&<div className="qt-save" title={text.trim()?'请先发送或清空未发送的内容':undefined}>
          {!owner&&<button type="button" className="qds-text" disabled={disabled} onClick={()=>void keep()}>保存为笔记</button>}
          {!combined&&<button type="button" className="qds-action" disabled={disabled}
            onClick={()=>transfer(true)}><Icon name="folder" size={15}/>{owner?'保存到原项目':'转入项目'}</button>}
        </div>}
        <DialogCloseButton className="qds-icon" label={committed?'关闭':'结束并清空'} disabled={saving} onClick={dismiss}/>
      </header>
      <div className="qt-policy" id="temporary-policy">
        <span>{committed?'关闭后保留已写入的记录。':combined?'关闭后清空。跨项目汇报仅可保存为个人笔记。':'关闭后清空，主动保存才会写入笔记或项目。'}</span>
        {entry.source&&(!note||source)&&<label title={entry.label}>
          <input type="checkbox" checked={include} disabled={!!note} onChange={e=>choose(e.target.checked)}/>
          <span>参考{entry.source.kind==='note'?'笔记正文':entry.source.kind==='report'?'本期项目记录':'项目台账和黑板'}「{entry.label}」</span>
        </label>}
      </div>
      <section className="qpc-chat" aria-label="本次问答">
        <div className="qpc-thread" ref={thread} role="log" aria-label="临时消息">
          {!note&&<div className="qt-start">
            <h3>想先聊点什么？</h3>
            <div>{(Object.keys(channelNames) as ChatChannel[]).map(key=>
              <button key={key} type="button" className="qds-action" aria-pressed={key===selected}
                onClick={()=>{pick(key===selected?undefined:key);input.current?.focus()}}>
                {key==='research'?'洞察研究':channelNames[key]}</button>)}</div>
          </div>}
          {turns?.map(turn=><article key={turn.id}>
            <div className="qt-question">{turn.question}</div>
            {turn.result?<AgentAnswerMarkdown text={turn.result.shape.answer}/>:
             turn.error||turn.stopped?<div className="qt-issue">
               <span>{turn.stopped?'已停止，未完成本轮问答。':turn.error}</span>
               <button className="qds-text" type="button" disabled={disabled||!!committed} onClick={()=>{
                 pick(turn.channel);edit(turn.question);input.current?.focus();
               }}>重新提问</button>
             </div>:<div className="qds-meta" role="status">{stopping?'正在停止…':'正在回答…'}</div>}
          </article>)}
        </div>
        {error&&<div className="qt-error" role="alert">{error}</div>}
        {!committed&&<ChatComposer onSend={send} field={{ref:input,'aria-label':'临时提问',value:text,maxLength:6000,
          autoComplete:'off',disabled:saving,placeholder:note?'继续追问…':'输入你的问题…',onChange:e=>{edit(e.target.value);warn('')}}}
          actions={<>
            <ChatAgent recipient={recipient}/>
            <ChannelPicker temporary canDirect={false} selected={selected} pick={pick}
              suggested={text.trim()?studioInput(text,{studio:note?.studio}).route.channel:undefined}/>
          </>}
          send={busy?<button type="button" className="qds-action qt-stop" disabled={stopping}
            onClick={()=>{stop(true);session.stop()}}>停止</button>:<ChatSendButton aria-label="发送临时提问" disabled={saving||!text.trim()}/>}/>}
      </section>
    </ModalDialog>
    {projects&&note&&<div className="qd-writing qt-projects"><Projects projectOnly current={{owner,refs:[]}} skip={note.id} conversation={note.studio}
      close={()=>transfer(false)} save={({owner})=>keep(owner)}/></div>}
  </>;
}
