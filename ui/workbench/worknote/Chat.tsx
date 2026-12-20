import {useLayoutEffect,useRef} from 'react';
import type {WorkAction} from '../../../src/data/workNote';
import type {StudioTurn} from '../../../src/data/travelStudio';
import {stopStudio,type studioJob} from '../../../src/data/studioStore';
import {turnOffer} from '../../../src/data/workRequest';
import {PromptButton} from '../../../src/components/ui/ai/PromptButton';
import {PromptField} from '../../../src/components/ui/ai/PromptField';
import {CopyAction,RetryAction} from '../../../src/components/ui/ai/ResponseActions';
import {StreamingResponse,useVisibleReply} from '../../../src/components/ui/ai/StreamingResponse';
import {streamingMarkdownPreview} from '../../../src/components/ui/ai/streamPacing';
import {InlineAiStatus} from '../../../src/components/ui/ai/InlineAiStatus';
import {WebSearch} from '../../../src/components/ui/ai/WebSearch';
import {ResultMarkdown} from '../../../src/components/results/ResultDocument';
import {Author} from '../studio/StudioChat';
import {NoteSidebarHead,ReferencePreview,SaveReply,useSidebar} from '../studio/StudioInspector';
import type {NoteReference} from '../../../src/data/noteDiscussion';
import {BrandDots,Btn,I,type DialogType} from './common';
import {type Note,type Offer,type Quote,type WorkLink,blockName} from './model';
import {Radial} from './Radial';
import {Visual} from './Media';

export type ChatDraft={text:string;action?:WorkAction;quote?:Quote};
type Inputs={
 n:Note;draft:ChatDraft;update:(d:ChatDraft)=>void;hide:()=>void;pin:(id?:string)=>void;
 link:(l:WorkLink[])=>void;open:(m:DialogType)=>void;omit:(key:string)=>void;
 hidden:boolean;preview:(o:Offer)=>void;locate:(o:Offer)=>void;send:(draft:ChatDraft,reference?:NoteReference)=>void;
 job:ReturnType<typeof studioJob>;pick:(a:WorkAction)=>void;
};
const brief:Record<WorkAction,string>={
 research:'找资料',table:'做对比表',flow:'流程图',photo:'找照片',illustration:'生成插画',progress:'写进展',
 draft:'起草正文',rewrite:'改写',list:'待办清单',talk:'一起梳理'
};
const doing:Record<WorkAction,string>={
 research:'查找公开资料',table:'核对资料，整理对比表',flow:'梳理流程节点',photo:'查找参考照片',illustration:'绘制插画',
 progress:'匹配项目任务',draft:'起草正文',rewrite:'调整选段',list:'提取待办',talk:'正在梳理'
};
const hints:Partial<Record<WorkAction,string>>={
 research:'想查哪些资料、比较哪些做法？',photo:'想找什么场景的实景照片？',illustration:'说说画面、风格和张数…',
 flow:'描述流程，或让助手根据上文绘制…',progress:'今天推进了什么？直接写下进展…',table:'希望比较哪些维度？'
};
function Turn({p,m,last}:{p:Inputs;m:StudioTurn;last:boolean}){
 const side=useSidebar()!;
 const {n,job}=p,reply=m.result,live=job?.id===m.id&&!reply?job:undefined;
 const action=m.work?.action||'talk',info=reply?.work;
 const offer=turnOffer(m,n.paper),b=offer?.data,done=n.paper.adopted[m.id];
 const previewing=offer&&n.pending?.id===offer.id;
 const answer=info?.answer||reply?.shape.answer||'';
 const fresh=useRef(!reply),text=useVisibleReply(answer,!!reply&&fresh.current);
 const typing=text!==answer;
 const progress=live?.progress,search=['research','photo','table'].includes(action);
 const label=progress?.stage==='rechecking'?action==='photo'?'正在补找照片':'正在复核结果':progress?.stage==='photos'?'正在核对原图':doing[action];
 const refs=m.work?.refs.flatMap((key,i)=>info?.used?.includes('R'+(i+1))?n.info.refs.filter(r=>r.key===key).map(v=>v.title+' · '+v.label):[])||[];
 const shown=previewing?n.pending!.data:b;
 const picture=shown?.images?.[shown.gallery?.[0]??0];
 const chosen=shown?.gallery?.length||0;
 const delivery=n.info.deliveries?.[m.id];
 return <>
  <div className="userLine"><div className="bubble">{m.reference&&<ReferencePreview value={m.reference}/>}{m.work?.quote&&<small>「{m.work.quote.range}」</small>}{m.question}</div></div>
  <article className="answer" tabIndex={-1} id={side.id+'-reply-'+m.id}>
   <div className="authorRow"><Author name={reply?.stats[0]?.provider||progress?.provider} turn={reply?{...m,applied:!!done}:undefined}/>
    <span className="grow"/>{reply&&<Btn i="pin" label="专注时固定这条回复" cls="xs" pressed={n.info.pin===m.id} run={()=>p.pin(m.id)} size={15}/>}</div>
   {live?<div className="workLive" aria-live="polite">
    {search&&!live.cancelled?<WebSearch searching defaultOpen label={label} rows={progress?.preview?.shape.sources}/>:<InlineAiStatus state={action==='talk'?'thinking':'writing'} label={live.cancelled?'正在停止':label} latticeAt={m.at}/>}
   </div>:reply?<>{!!info?.links.length&&<button className="refs" onClick={()=>p.link(info.links)}><BrandDots links={info.links}/>{info.links.length} 个来源<I n="chevron-right" size={12}/></button>}
    {!!refs.length&&<small className="usedScope">参考了 {refs.join('、')}</small>}
    <div className="say"><StreamingResponse text={text} active={typing}><ResultMarkdown text={typing?streamingMarkdownPreview(text):text}/></StreamingResponse></div>
    {info?.issue&&info.issue!==answer&&<small className="warn">{info.issue}</small>}
    {!typing&&offer&&b&&<button className={'artifact '+(previewing?'active':'')+(done?' complete':'')} onClick={()=>previewing||done?p.locate(offer):p.preview(offer)}>
     <span className="gly">{picture?<Visual image={picture}/>:<I n={b.type==='flow'?'flow':b.type==='matrix'?'table':b.type==='progress'?'check-square':'document'} size={21}/>}</span>
     <span className="desc"><strong>{picture?picture.title+(chosen>1?' 等 '+chosen+' 张':''):['p','h','quote','progress'].includes(b.type)?blockName[b.type]:b.text}</strong>
      <small>{done?delivery&&!delivery.cancelled?delivery.done?'已同步 · 查看任务':n.locked?'正在同步…':'同步未完成，点击核对':'已写入 · 查看位置':previewing?'预览中 · '+n.pending!.to.label:'打开预览 · '+offer.to.label}</small></span>
     <I n={done?'check-circle':previewing?'arrow-right':'chevron-right'} size={17}/></button>}
    {!typing&&last&&action==='research'&&!!info?.links.length&&<button className="follow" onClick={()=>p.pick('table')}><I n="table" size={14}/>整理成对比表</button>}
   </>:<p className="workIssue">{m.error||'上次请求未完成，原话已保留。'}</p>}
   {!live&&!typing&&<div className="workActions"><SaveReply turn={m}/>{reply&&<CopyAction value={()=>answer}/>}<RetryAction disabled={!!job||n.locked} onRetry={()=>p.send({text:m.question,action,quote:m.work?.quote},m.reference)}/></div>}
  </article>
 </>;
}

export function Chat(p:Inputs){
 const side=useSidebar()!;
 const {n,job,draft,update,open}=p,scope=n.info.refs,{action,text,quote}=draft;
 const thread=useRef<HTMLDivElement>(null),bottom=useRef(true);
 useLayoutEffect(()=>{
   const node=thread.current!;
   function follow(){if(bottom.current)node.scrollTop=node.scrollHeight}
   function move(e:WheelEvent){if(e.deltaY<0)bottom.current=false}
   function touch(){bottom.current=false}
   node.addEventListener('wheel',move,{passive:true});node.addEventListener('touchstart',touch,{passive:true});
   node.addEventListener('pointerdown',touch);
   follow();const observer=new ResizeObserver(follow);observer.observe(node.firstElementChild!);
   return ()=>{observer.disconnect();node.removeEventListener('wheel',move);node.removeEventListener('touchstart',touch);node.removeEventListener('pointerdown',touch)};
 },[]);
 useLayoutEffect(()=>{if(job)bottom.current=true},[job?.id]);
 const submit=()=>{if(!job&&text.trim()&&!n.locked){bottom.current=true;p.send(draft,side.reference)}};
 return <aside className="assistant" aria-label="批注与对话" hidden={p.hidden}>
  <NoteSidebarHead busy={!!job} close={<Btn i="panel" label="收起侧栏" run={p.hide} cls="fold-chat"/>}
   extra={<button className="slim" onClick={()=>open('references')}><I n="attachment" size={15}/>参考项目{!!scope.length&&<b className="num">{scope.length}</b>}</button>}/>
  <div ref={thread} className="chatHistory scroll" role="tabpanel" id={side.id+'-chat'} aria-labelledby={side.id+'-tab-chat'} hidden={side.selected} onScroll={e=>{
    const el=e.currentTarget;if(el.scrollHeight-el.scrollTop-el.clientHeight<15)bottom.current=true;
  }}><div>
   {!n.chat.length&&<div className="zero"><span className="emptyIcon"><I n="message" size={20}/></span>
    <b>接着这篇笔记，一起梳理</b><p>你可以先写正文。需要资料、配图或流程图时，随时在这里问。</p>
    <div className="emptyActions"><button onClick={()=>p.pick('research')}><I n="globe" size={15}/>查找资料</button>
     <button onClick={()=>open('references')}><I n="attachment" size={15}/>引用其他项目</button></div></div>}
   {n.chat.map((m,i)=><Turn p={p} m={m} key={m.id} last={i===n.chat.length-1}/>)}
  </div></div>
  <div className="promptArea">
   <Radial pick={p.pick} seed={text} card={()=>open('cards')}/>
   <div className="composer" data-slot="prompt-box">
    {side.reference&&<ReferencePreview value={side.reference} remove={()=>side.attach(undefined)}/>}
    {(!!scope.length||quote||action)&&<div className="included">
      {action&&<button title="清除工具" aria-label={'清除工具 '+brief[action]} onClick={()=>update({...draft,action:undefined})}><span>{brief[action]}</span><I n="close" size={12}/></button>}
      {quote&&<button title="移除选段" onClick={()=>update({...draft,quote:undefined})}><span>「{quote.range}」</span><I n="close" size={12}/></button>}
      {scope.map(r=><button key={r.key} title={'移除参考 '+r.label} onClick={()=>p.omit(r.key)}><I n="folder" size={13}/><span>{r.title} · {r.label}</span><I n="close" size={12}/></button>)}</div>}
    {(action==='photo'||action==='illustration')&&<div className="imageMode" data-segment-control="" role="group" aria-label="配图方式">
      <button aria-pressed={action==='photo'} onClick={()=>p.pick('photo')}>找参考照片</button>
      <button aria-pressed={action==='illustration'} onClick={()=>p.pick('illustration')}>生成插画</button></div>}
    <PromptField ref={side.field} id="work-prompt" aria-label="向 Agent 提问" rows={2} maxLength={6000}
     placeholder={action&&hints[action]||(side.reference?.kind==='annotation'?'围绕这条批注，问问 Agent…':quote||side.reference?'说说这段想怎么改…':side.selected?'和 Agent 聊聊这篇笔记…':'找资料、改选段，或写一句进展…')} value={text}
     onChange={e=>update({...draft,text:e.target.value})} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();if(!e.repeat)submit()}}}/>
    <div className="composeTools"><Btn i="attachment" label="添加参考资料" run={()=>open('attachment')}/>
     <span className="grow"/><PromptButton className="send" stopping={!!job} aria-label={job?'停止生成':'发送'} disabled={job?job.cancelled:!text.trim()||n.locked}
      onClick={()=>job?void stopStudio(n.id):submit()}/></div>
   </div>
   <small className="demoNote">{n.pending?'确认前不会改动正文':job?'整理中，仍可继续写作':'对话保存在这篇笔记里'}</small>
  </div>
 </aside>
}

export function Pinned({m,exit,unpin,link}:{m:StudioTurn;exit:()=>void;unpin:()=>void;link:Inputs['link']}){
 const b=m.work?.offer?.data,work=m.result?.work;
 return <aside className="pinned" aria-label="专注参考"><header className="bar"><I n="pin" size={15}/><strong>固定参考</strong><span className="grow"/><Btn i="panel" label="展开对话" run={exit}/><Btn i="close" label="取消固定" run={unpin}/></header>
   <div className="pinBody scroll"><p className="question">{m.question}</p><ResultMarkdown text={work?.answer||m.result?.shape.answer||''}/>
    {b?.cells&&b.cells.slice(1).map((row,i)=><section key={i} className="pinItem"><b>{row[0]}</b>{row.slice(1).map((v,j)=><div key={j} className="pinPair"><small>{b.cells![0][j+1]}</small>{v}</div>)}</section>)}
    {b?.images?.map((v,i)=><Visual key={i} image={v}/>)}
    {b?.items?.map((v,i)=><p key={i}>{i+1} · {v}</p>)}
    {!!work?.links.length&&<button className="hintAct" onClick={()=>link(work.links)}>查看 {work.links.length} 条来源</button>}
   </div></aside>
}
