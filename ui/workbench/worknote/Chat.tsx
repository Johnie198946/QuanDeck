import {OutlineAnswer,PageReply,PagePrompt,usePageComposer} from '../studio/PageReply';
import {ChatAgent,useChatConnection} from '../../../src/components/chat/ChatAgent';
import {useFollowing} from './FollowContext';
import {useCallback,useLayoutEffect,useMemo,useRef,useSyncExternalStore} from 'react';
import {studioRoute} from '../../../src/data/studioIntents';
import type {useChatDraft} from './useChatDraft';
import {studioWaitLabel} from '../../../src/data/studioProgress';
import {prepareConversation} from '../../../src/integration/assistantQuestions';
import {isLocalOnly} from '../../../src/data/chat/privacy';
import {WorkDuringReply} from './WorkTracking';
import type {WorkTarget} from '../../../src/data/projections/workWriting';
import {ImpactFindings} from '../DocumentImpact';
import {NoteMessageMedia,questionCaption,useNotePaste} from '../../../src/components/knowledge/NoteMedia';
import {PhotoBriefSources} from '../../../src/components/knowledge/PhotoBriefSources';
import type {NotePaste,TurnMedia} from '../../../src/data/notePaste';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {currentProduction} from '../../../src/data/workProduction';
import {useReplyScroll} from '../studio/useReplyScroll';
import {ChannelPicker} from '../studio/ChannelPicker';
import type {ChatChannel} from '../../../src/data/chat/channels';
import {Comments} from './Remarks';
import {editionNames} from '../../../src/data/workEditions';
import type {WorkAction,WorkRemark,StudyLens,NotePoint,NoteAction} from '../../../src/data/workNote';
import {noteActions,notePrompts} from '../../../src/data/noteReading';
import {requiresLocalHandling} from '../../../src/data/chat/commands';
import {NoteChatIntro} from './NoteChatIntro';
import {NoteReading,ReadingResult} from './NoteReading';
import type {WorkInput} from '../../../src/data/workRequest';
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
import {ResultMarkdown,slideReply} from '../../../src/components/results/ResultDocument';
import {Author,InterruptedContent,TurnQuestion} from '../studio/StudioChat';
import {MessageText} from '../studio/MessageSelection';
import {ChatTasks} from '../studio/ChatTasks';
import {NoteSidebarHead,ReferencePreview,SaveReply,useSidebar} from '../studio/StudioInspector';
import type {NoteReference} from '../../../src/data/noteDiscussion';
import {BrandDots,Btn,I,type DialogType} from './common';
import {type Note,type Offer,type Quote,type WorkLink,blockName} from './model';
import {Visual} from './Media';

export type ChatDraft={text:string;research?:import('../../../src/data/researchOutline').ResearchCommand;noteAction?:NoteAction;retryOf?:string;media?:TurnMedia;guided?:boolean;feedback?:string;direct?:boolean;retry?:string;channel?:ChatChannel;remarks?:WorkRemark[];lens?:StudyLens;action?:WorkAction;quote?:Quote;decision?:{reuse:boolean}};
type Inputs={
 outlineId?:string;showOutline:()=>void;project?:string;format:boolean;plan:(draft:ChatDraft)=>WorkInput;prepare:(p:NotePoint)=>void;refresh:(m:StudioTurn)=>void;
 assignments:WorkTarget[];track:()=>void;changed:boolean;record:(task:WorkTarget)=>void;
 n:Note;go:(id:string)=>void;drafts:ReturnType<typeof useChatDraft>;hide:()=>void;pin:(id?:string)=>void;
 link:(l:WorkLink[])=>void;open:(m:DialogType)=>void;omit:(key:string)=>void;
 hidden:boolean;preview:(o:Offer)=>void;locate:(o:Offer)=>void;send:(draft:ChatDraft,reference?:NoteReference,paste?:NotePaste,clear?:()=>void)=>void;
 job:ReturnType<typeof studioJob>;pick:(a:'table'|'photo'|'illustration')=>void;
};
const brief:Record<WorkAction,string>={
 ...editionNames,review:'修改标记',research:'找资料',table:'做对比表',flow:'流程图',photo:'找照片',illustration:'生成插画',progress:'写进展',
 draft:'起草正文',rewrite:'改写',list:'待办清单',talk:'一起梳理'
};
const doing:Record<WorkAction,string>={
 study:'核对证据，撰写研究报告',briefing:'梳理进展和决策项',management:'梳理里程碑和依赖',review:'逐条核对标记',
 research:'查找公开资料',table:'核对资料，整理对比表',flow:'梳理流程节点',photo:'查找参考照片',illustration:'绘制插画',
 progress:'匹配项目任务',draft:'起草正文',rewrite:'调整选段',list:'提取待办',talk:'正在梳理'
};
const hints:Partial<Record<WorkAction,string>>={
 research:'想查哪些资料、比较哪些做法？',photo:'想找什么场景的实景照片？',illustration:'说说画面、风格和张数…',
 flow:'描述流程，或让助手根据上文绘制…',progress:'今天推进了什么？直接写下进展…',table:'希望比较哪些维度？'
};
export function retryDraft(m:StudioTurn):ChatDraft{
 return {text:m.question,noteAction:m.work?.noteAction,media:m.media,retryOf:m.id,retry:m.workspace?m.id:undefined,
   research:m.error?m.work?.research:undefined,guided:m.work?.guided,feedback:m.work?.feedback,direct:m.direct,action:m.interpret||m.direct?undefined:m.work?.action??'talk',
   decision:m.resolved?{reuse:!!m.reuse}:undefined,channel:m.channel,quote:m.work?.quote,remarks:m.work?.remarks,lens:m.work?.lens};
}
function Turn({p,m,last}:{p:Inputs;m:StudioTurn;last:boolean}){
 const side=useSidebar()!;
 const following=useFollowing();
 const {n,job}=p,reply=m.result,live=job?.id===m.id&&!reply?job:undefined;
 const action=m.work?.action||'talk',info=reply?.work;
 const offer=m.media?.photoBrief&&m.applied?undefined:turnOffer(m,n.paper),b=offer?.data,done=n.paper.adopted[m.id];
 const written=done&&n.paper.blocks.find(block=>done.includes(block.id)&&block.type==='matrix');
 const tracking=written&&side.note.agentFollows?.some(f=>!f.ended&&f.target.kind==='matrix'&&f.target.id===written.id);
 const previewing=offer&&n.pending?.id===offer.id;
 const answer=info?.answer||reply?.shape.answer||'';
 const received=useRef(!!reply);
 useLayoutEffect(()=>{if(live?.progress.text||live?.progress.excerpt)received.current=true},[live?.progress.text,live?.progress.excerpt]);
 const text=useVisibleReply(answer,!!reply&&!received.current);
 const typing=text!==answer;
 const slide=useMemo(()=>typing?undefined:slideReply(answer,m.page?'presentation-outline':m.methodPlan?.stage),[answer,typing,m.methodPlan,m.page]);
 const response=useMemo(()=><StreamingResponse text={text} active={typing}>
   {slide?.image??<ResultMarkdown text={typing?streamingMarkdownPreview(text):text}/>}
 </StreamingResponse>,[text,typing,slide]);
 const photos=useMemo(()=>m.media?.photoBrief&&<PhotoBriefSources note={side.note} turn={m}/>,[side.note,m]);
 const progress=live?.progress,search=['research','photo','table','study'].includes(action);
 const label=progress&&studioWaitLabel(progress)||(m.impact?'正在检查修改影响':progress?.stage==='rechecking'?action==='photo'?'正在补找照片':'正在复核结果':progress?.stage==='photos'?'正在核对原图':progress?.stage==='checking'?'正在核对结果':
   m.work?.research?.phase==='revise'?'按批注修订提纲':m.work?.research?.phase==='outline'?'梳理研究提纲':doing[action]);
 const refs=m.work?.refs.flatMap((key,i)=>info?.used?.includes('R'+(i+1))?n.info.refs.filter(r=>r.key===key).map(v=>v.title+' · '+v.label):[])||[];
 const shown=previewing?n.pending!.data:b;
 const picture=shown?.images?.[shown.gallery?.[0]??0];
 const chosen=shown?.gallery?.length||0;
 const delivery=n.info.deliveries?.[m.id];
 return <>
  <div className="userLine"><div className="bubble">{m.reference&&<ReferencePreview value={m.reference}/>}{m.work?.research?.comments?.map(c=><small key={c.section}><b>{c.section?'第 '+c.section+' 节':'全篇'}</b>　{c.text}</small>)}{m.work?.quote&&<small>「{m.work.quote.range}」</small>}{m.work?.remarks?.map((r,i)=><small key={i}><b>{i+1} · {r.quote.range}</b><br/>{r.comment}</small>)}<TurnQuestion note={side.note} turn={m}/></div></div>
  <article className="answer" tabIndex={-1} id={side.id+'-reply-'+m.id}>
   <div className="authorRow"><Author connection={m.agentConnectionId} name={reply?.stats[0]?.provider||progress?.provider} turn={reply?{...m,applied:!!done}:undefined}/>
    <span className="grow"/>{reply&&<Btn i="pin" label="专注时固定这条回复" cls="xs" pressed={n.info.pin===m.id} run={()=>p.pin(m.id)} size={15}/>}</div>
   <ImpactFindings check={side.check} turn={m}/>
   {live?<div className="workLive">
    {search&&!live.cancelled?<WebSearch searching startedAt={m.at} defaultOpen label={progress?.photoCount?label+' · 已载入 '+progress.photoCount+' 张':label} rows={progress?.preview?.shape.sources}/>:<InlineAiStatus state={action==='talk'?'thinking':'writing'} label={live.cancelled?'正在停止':label} latticeAt={m.at}/>}
    {!live.cancelled&&!m.direct&&!m.impact&&!!p.assignments.length&&
      <WorkDuringReply rows={p.assignments} track={p.track} changed={p.changed} locked={n.locked} record={p.record}/>}
    {!live.cancelled&&progress&&(progress.text||progress.excerpt||!!progress.outline?.length)&&
      <div className="say qd-live-message">
        {progress.text}
        {progress.excerpt&&<div className="workExcerpt"><small>{progress.excerpt.kind==='change'?'改文预读':'正文预读'} · 待确认</small>
          <p>{progress.excerpt.text}</p></div>}
        {!!progress.outline?.length&&<small>已收到章节 · {progress.outline.join(' / ')}</small>}
      </div>}
   </div>:reply?<>{!!info?.links.length&&<button className="refs" onClick={()=>p.link(info.links)}><BrandDots links={info.links}/>{info.links.length} 个来源<I n="chevron-right" size={12}/></button>}
    {!!refs.length&&<small className="usedScope">参考了 {refs.join('、')}</small>}
    <div className="say"><OutlineAnswer turn={m}><MessageText role="answer" id={m.id}>{response}</MessageText></OutlineAnswer></div>
    {photos}
    {!typing&&!info?.outline&&<ReadingResult turn={m} n={n} go={p.go} prepare={p.prepare} refresh={()=>p.refresh(m)} busy={!!job||n.locked}/>}
    {info?.outline&&m.work?.research&&<>{p.outlineId===m.id?
      <button type="button" className="artifact" onClick={p.showOutline}><span className="gly"><I n="toc" size={20}/></span>
       <span className="desc"><strong>{info.outline.title}</strong><small>提纲第 {m.work.research.version} 版 · {info.outline.sections.length} 节 · 查看与批注</small></span>
       <I n="chevron-right" size={16}/></button>:
      <details className="outlineHistory"><summary>查看提纲第 {m.work.research.version} 版</summary>
        <strong>{info.outline.title}</strong><p>{info.outline.focus}</p>
        {info.outline.sections.map((s,i)=><p key={i}>{i+1}. {s.title}　{s.point}　{s.evidence}{s.visual&&' · '+s.visual}</p>)}
      </details>}</>}
    {!typing&&info?.verifiedImages!==undefined&&<small className="usedScope">{info.verifiedImages?'初稿附有 '+info.verifiedImages+' 张已载入的参考照':'没有通过原页和图片核对的照片。'}</small>}
    {!typing&&last&&info?.verifiedImages===0&&<button className="follow" onClick={()=>p.pick('photo')}><I n="picture" size={14}/>补找照片</button>}
    {!typing&&last&&action==='photo'&&info?.issue&&!offer&&!job&&<button className="follow" onClick={()=>p.pick('illustration')}><I n="picture" size={14}/>改用插画</button>}
    {info?.issue&&info.issue!==answer&&<small className="warn">{info.issue}</small>}
    {!!offer&&p.changed&&m.id===n.info.pending&&!done&&<button type="button" className="workParallel" onClick={p.track} aria-haspopup="dialog">
      <I n="alert" size={15}/>发送后分工或材料有更新，查看变化<I n="chevron-right" size={13}/></button>}
    {!typing&&offer&&b&&<button className={'artifact '+(previewing?'active':'')+(done?' complete':'')} onClick={()=>previewing||done?p.locate(offer):p.preview(offer)}>
     <span className="gly">{picture?<Visual image={picture}/>:<I n={b.type==='flow'?'flow':b.type==='matrix'?'table':b.type==='progress'?'check-square':'document'} size={21}/>}</span>
     <span className="desc"><strong>{offer.changes?offer.data.text:offer.edition?offer.edition.title:picture?picture.title+(chosen>1?' 等 '+chosen+' 张':''):['p','h','quote','progress'].includes(b.type)?blockName[b.type]:b.text}</strong>
      <small>{done?delivery&&!delivery.cancelled?delivery.done?'已同步 · 查看任务':n.locked?'正在同步…':'同步未完成，点击核对':'已写入 · 查看位置':previewing?'预览中 · '+n.pending!.to.label:'打开预览 · '+offer.to.label}</small></span>
     <I n={done?'check-circle':previewing?'arrow-right':'chevron-right'} size={17}/></button>}
    {!typing&&following&&written&&!tracking&&<button className="follow" disabled={following.disabled}
      onClick={()=>following.start({target:{kind:'matrix',id:written.id}})}><I n="clock" size={14}/>有新材料时，帮我核对这张表</button>}
    {!typing&&last&&!written&&following&&!m.direct&&!m.impact&&!!done&&<button className="follow" disabled={following.disabled}
      onClick={()=>{
        const b=n.paper.blocks.find(block=>done.includes(block.id)&&block.type==='p'&&!block.code&&block.text.trim()&&block.text.length<=3600);
        following.start(b?{blocks:n.paper.blocks,quote:{id:b.id,before:b.text,range:b.text,start:0,end:b.text.length}}:{});
      }}><I n="clock" size={14}/>持续跟进</button>}
    {!typing&&last&&action==='research'&&!!info?.links.length&&<button className="follow" onClick={()=>p.pick('table')}><I n="table" size={14}/>整理成对比表</button>}
   </>:<><p className="workIssue">{m.error==='系统分析未成功完成'?'Agent 这次没有完成回复，正文已保留。可点下方「重新生成」重试。':m.error||'上次请求未完成，原话已保留。'}</p>{!!m.photoCheckpoint?.length&&last&&<small>已读 {m.photoCheckpoint.length} 张，重新生成时会核对原图后继续。</small>}<InterruptedContent noteId={n.id} turn={m}/></>}
   {!live&&!typing&&<div className="workActions">{reply&&<PageReply text={answer} from={{turnId:m.id}}/>}<SaveReply turn={m}/>{reply&&<CopyAction label={slide?'复制 SVG 源码':undefined} value={()=>slide?.source??answer}/>}{(!m.impact||!reply)&&<RetryAction disabled={!!job||n.locked} onRetry={()=>m.impact?void side.check.run():p.send(retryDraft(m),m.reference)}/>}</div>}
  </article>
 </>;
}

export function Chat(p:Inputs){
 return <ChatPanel p={p}>{p.n.chat.map((m,i)=><Turn p={p} m={m} key={m.id} last={i===p.n.chat.length-1}/>)}</ChatPanel>;
}

// Pass history as children so a local keystroke doesn't reparse earlier
// Markdown replies. Progress, note edits and real turn changes still flow in.
function ChatPanel({p,children}:{p:Inputs;children:React.ReactNode}){
 const agentConnectionId=useChatConnection();
 const side=useSidebar()!;
 const {n,job,drafts,open}=p,scope=n.info.refs;
 const {draft,preview}=useSyncExternalStore(drafts.subscribe,drafts.view);
 const {action,text,quote}=draft,{update}=drafts;
 const book=usePageComposer(prompt=>{
   if(drafts.read().text.trim()||drafts.read().action||drafts.read().quote||drafts.read().remarks?.length||side.reference)
     toast('输入框里已有草稿，已为你保留。');
   else update({text:prompt});
   side.field.current?.focus();
 });
 const plan=useCallback(()=>p.plan(preview),[p.plan,preview]);
 const {thread,latest,jump}=useReplyScroll(n.chat.at(-1)?.id,p.hidden||side.selected);
 const {toast}=useWorkdeck();
 const pasted=useNotePaste(side.field,s=>toast(s,'error'),n.locked);
 const hasMarks=!!draft.remarks?.length;
 const needs=currentProduction(n.info)?.brief;
 const direct=draft.direct&&!action&&!hasMarks&&!quote&&!side.reference;
 const local=requiresLocalHandling(text);
 const command=/^\/(?:chat|工作台)\s/iu.test(text.trim());
 const canChoose=!hasMarks&&!direct&&!local&&!command&&(!action||!!draft.noteAction)&&!pasted.has;
 function choose(noteAction:NoteAction){
   const custom=text.trim()&&(!draft.noteAction||text!==notePrompts[draft.noteAction]);
   update({text:custom?text:notePrompts[noteAction],quote,noteAction,action:noteAction==='organize'?'table':'talk'});
   side.chat();requestAnimationFrame(()=>side.field.current?.focus());
 }
 const ready=hasMarks?draft.remarks!.every(r=>r.comment.trim()):!!text.trim()||pasted.has;
 const submit=()=>{if(!job&&ready&&!n.locked){drafts.flush();latest();p.send(drafts.read(),side.reference,pasted.draft,pasted.clear)}};
 return <aside className="assistant" aria-label="批注与对话" hidden={p.hidden}>
  <NoteSidebarHead busy={!!job} close={<Btn i="panel" label="收起侧栏" run={p.hide} cls="fold-chat"/>}
   extra={<button className="slim" onClick={()=>open('references')}><I n="attachment" size={15}/>参考项目{!!scope.length&&<b className="num">{scope.length}</b>}</button>}/>
  <div ref={thread} className="chatHistory scroll" role="tabpanel" id={side.id+'-chat'} aria-labelledby={side.id+'-tab-chat'} hidden={side.selected} tabIndex={-1}><div>
   {!n.chat.length&&!side.hasTasks&&!job&&!p.hidden&&!side.selected&&<NoteChatIntro>
    {needs&&<><strong>{needs.goal||'先准备材料，再一起改文案'}</strong>
      <p>{[needs.audience&&'面向'+needs.audience,needs.format==='html'?'HTML 网页':'Markdown 文档'].filter(Boolean).join(' · ')}</p>
      <p>{n.info.intake?'从上方任务逐项补进展或起草小节。':''}也可以在这里补充事实，等材料齐了再起草整篇。</p>
    </>}
   </NoteChatIntro>}
   {children}
   {side.hasTasks&&<ChatTasks latest={latest}/>}
  </div></div>
  <div className="promptArea">
   {jump&&<div className="qds-work-tools">{jump}</div>}
   <div className="composer" data-slot="prompt-box" {...pasted.drop}>
    {local?<small className="readingLocal">本机处理 · 不附加正文</small>:direct?<small className="readingLocal">{pasted.has?'直接对话 · 包含所选附件':'直接对话 · 只发原话'}</small>:command?<small className="readingLocal">工作台查询</small>:
     book?.page&&!action&&!hasMarks&&!quote&&!side.reference&&draft.channel!=='travel'?<PagePrompt/>:
     !hasMarks&&!side.selected&&<NoteReading plan={plan} project={p.project} choose={choose} active={draft.noteAction}
       refs={scope.length} quote={quote?.range} format={p.format} canChoose={canChoose} automatic={!action&&!quote&&!side.reference}/>}
    {side.reference&&<ReferencePreview value={side.reference} remove={()=>side.attach(undefined)}/>}
    {!direct&&(!!scope.length&&!book?.page||quote||action)&&<div className="included">
      {action&&<button title="清除工具" aria-label={'清除工具 '+(draft.noteAction?noteActions[draft.noteAction]:brief[action])} onClick={()=>update({...draft,action:undefined,noteAction:undefined})}><span>{draft.noteAction?noteActions[draft.noteAction]:brief[action]}</span><I n="close" size={12}/></button>}
      {quote&&<button title="移除选段" onClick={()=>update({...draft,quote:undefined})}><span>「{quote.range}」</span><I n="close" size={12}/></button>}
      {scope.map(r=><button key={r.key} title={'移除参考 '+r.label} onClick={()=>p.omit(r.key)}><I n="folder" size={13}/><span>{r.title} · {r.label}</span><I n="close" size={12}/></button>)}</div>}
    {(action==='photo'||action==='illustration')&&<div className="imageMode" data-segment-control="" role="group" aria-label="配图方式">
      <button aria-pressed={action==='photo'} onClick={()=>p.pick('photo')}>找参考照片</button>
      <button aria-pressed={action==='illustration'} onClick={()=>p.pick('illustration')}>生成插画</button></div>}
    {hasMarks&&<Comments marks={draft.remarks!} go={p.go} blocks={n.paper.blocks} write={remarks=>update({...draft,remarks:remarks.length?remarks:undefined})}/>}
    {pasted.tray}
    <PromptField nativeDraft onPaste={pasted.paste} ref={side.field} id="work-prompt" aria-label="向 Agent 提问" rows={2} maxLength={6000}
     placeholder={book?.page&&!direct&&!action&&!quote&&!hasMarks&&!side.reference?'这一页想怎么改？':hasMarks?'可补充整体要求，点发送统一修改…':action&&hints[action]||(side.reference?.kind==='annotation'?'围绕这条批注，问问 Agent…':side.reference?.kind==='message'?'围绕这段对话追问…':quote||side.reference?'说说这段想怎么改…':side.selected?'和 Agent 聊聊这篇笔记…':'找资料、改选段，或写一句进展…')} value={text}
     onBlur={drafts.flush} onChange={e=>{
       drafts.type(e.target.value);
       if(!job&&!n.locked&&e.target.value.trim()&&!isLocalOnly(e.target.value))prepareConversation(n.info.owner?.project,'studio',agentConnectionId);
     }} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();if(!e.repeat)submit()}}}/>
    <div className="composeTools"><ChatAgent raw={draft.direct}/><Btn i="attachment" label="添加参考资料" run={()=>open('attachment')}/>{pasted.upload}
     {!action&&!hasMarks&&!quote&&!side.reference&&!side.selected&&<ChannelPicker selected={draft.channel} suggested={studioRoute(text,side.note.studio).channel}
       direct={draft.direct} pick={(channel,direct)=>{update({...draft,channel,direct});side.field.current?.focus()}}/>}
     <span className="grow"/><PromptButton className="send" stopping={!!job} aria-label={job?'停止生成':'发送'} disabled={job?job.cancelled:!ready||n.locked}
      onClick={()=>job?void stopStudio(n.id):submit()}/></div>
   </div>
   {(n.pending||job)&&<small className="demoNote">{n.pending?'确认前不会改动正文':'整理中，仍可继续写作'}</small>}
  </div>
 </aside>
}

export function Pinned({m,exit,unpin,link}:{m:StudioTurn;exit:()=>void;unpin:()=>void;link:Inputs['link']}){
 const side=useSidebar()!;
 const b=m.work?.offer?.data,work=m.result?.work;
 return <aside className="pinned" aria-label="专注参考"><header className="bar"><I n="pin" size={15}/><strong>固定参考</strong><span className="grow"/><Btn i="panel" label="展开对话" run={exit}/><Btn i="close" label="取消固定" run={unpin}/></header>
   <div className="pinBody scroll"><div className="question">{questionCaption(m.question,m.media)}<NoteMessageMedia note={side.note} media={m.media}/></div><ResultMarkdown text={work?.answer||m.result?.shape.answer||''}/>
    {b?.cells&&b.cells.slice(1).map((row,i)=><section key={i} className="pinItem"><b>{row[0]}</b>{row.slice(1).map((v,j)=><div key={j} className="pinPair"><small>{b.cells![0][j+1]}</small>{v}</div>)}</section>)}
    {b?.images?.map((v,i)=><Visual key={i} image={v}/>)}
    {b?.items?.map((v,i)=><p key={i}>{i+1} · {v}</p>)}
    {!!work?.links.length&&<button className="hintAct" onClick={()=>link(work.links)}>查看 {work.links.length} 条来源</button>}
   </div></aside>
}
