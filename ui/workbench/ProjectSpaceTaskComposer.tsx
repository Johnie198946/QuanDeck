import {ChatAgent} from '../../src/components/chat/ChatAgent';
import {TemporaryButton,useConversationEntry} from '../../src/components/chat/ConversationAccess';
import {projectEntry} from '../../src/data/temporaryConversation';
import {AgentLogo} from '../../src/components/ui/AgentLogo';
import {isLocalOnly} from '../../src/data/chat/privacy';
import {PromptButton} from '../../src/components/ui/ai/PromptButton';
import {PromptField} from '../../src/components/ui/ai/PromptField';
import {HtmlAnnotationChips,htmlAnnotationFeedback,useHtmlAnnotations} from '../../src/components/runtime/HtmlAnnotationContext';
import {captureSpokenExperience} from '../../src/data/experienceEvidence';
import {ChatRevisionQuote} from './ChatMessages';
import {ChatComposer,ChatSendButton} from './ChatComposer';
import {ExperienceHint} from './ExperienceHint';
import {ExperienceSavedNotice} from './ExperienceSavedNotice';
import { useEffect, useRef, useState } from 'react';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { Icon } from '../../src/components/ui/Icon';
import { clearTaskInputDraft, hasTaskInput, newTaskInputDraft, readTaskInputDraft, storeTaskInputDraft, type TaskInputDraft } from '../../src/data/taskInput';
import { saveOutputFile, removeOutputFile } from '../../src/data/outputFiles';
import { validateTaskAttachments } from '../../src/data/taskAttachments';
import type { OutputAttachment } from '../../src/data/types';
import type { ProjectBranch } from '../../src/data/projections/projectBranches';
import { currentTaskExecution, sendProjectSpaceTaskInput } from '../../src/data/projectTaskInput';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import {writebackNotes, writeProjectResultToNote} from './projectNoteWriteback';
import type {TaskQuestion} from '../../src/components/chat/useTaskQuestions';
import {useFormQuestion} from '../../src/components/chat/useFormQuestion';
import { submissionInputId } from '../../src/data/projections/projectSpaceTaskActivity';

export const taskDraftKey=({projectId,taskId,itemId}:ProjectBranch)=>'quandeck.task-activity.'+JSON.stringify([projectId,taskId,itemId??null]);

export function ProjectSpaceTaskComposer({branch,onSetup,pendingAgentChange,selectedAgent,comment=false,suggestion,ask,follow,planAgents,hasReply,running}:{
  follow?:(draft:TaskInputDraft,parallel?:boolean)=>void;planAgents?:ReadonlyMap<string,string>;hasReply?:boolean;running?:boolean;
  branch:ProjectBranch;ask?:TaskQuestion;suggestion?:{label:string;text:string;quote?:string;icon:import('../../src/components/ui/Icon').IconName};comment?:boolean;pendingAgentChange?:boolean;selectedAgent?:string;onSetup?:(message:string)=>void}) {
  const annotations=useHtmlAnnotations();
  const annotationText=htmlAnnotationFeedback(annotations?.marks);
  const {api,refreshProjects}=useWorkdeck(), {taskId,itemId,projectId}=branch;
  const {library}=useKnowledgeLibrary();
  const sources=writebackNotes(branch.row.snapshot,taskId,itemId,library.notes);
  const [destination,setDestination]=useState('');
  const storageKey=taskDraftKey(branch);
  const [choosing,choose]=useState(false);
  const routeButton=useRef<HTMLButtonElement>(null);
  const directQuestion=useFormQuestion(storageKey);
  const [draft,setDraft]=useState(()=>readTaskInputDraft(localStorage,storageKey));
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const fileInput=useRef<HTMLInputElement>(null),locked=useRef(false),alive=useRef(true);
  const latest=useRef(draft),field=useRef<HTMLTextAreaElement>(null);
  useConversationEntry('task',field,undefined,field,()=>projectEntry(branch.row.snapshot,undefined,branch.task.subprojectId));
  const [experience,setExperience]=useState<{id:string;label:string}>();
  async function rememberInput(id:string,text:string) {
    try {
      const result=await captureSpokenExperience({text,mode:'instruction',source:{
        id,kind:'task',projectId,taskId,title:branch.title,quote:text},context:{title:branch.title,previous:(itemId?branch.row.snapshot.orchestrations?.[taskId]?.items[itemId]?.inputs:branch.task.inputs)?.at(-1)?.text}});
      if(alive.current && result.receiptId)setExperience({id:result.receiptId,label:result.action==='save'?'已记住':'经验已更新'});
      if(alive.current && result.action==='unresolved')setError('请在经验目录选中要修改的经验。');
    } catch {if(alive.current)setError(previous=>previous || '任务记录已保存，经验保存失败。');}
  }
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  function update(next:TaskInputDraft) {
    latest.current=next;
    if(alive.current){setDraft(next);setError('');setNotice('');choose(false);}
    try{storeTaskInputDraft(localStorage,storageKey,next);}
    catch{if(alive.current)setError('草稿暂时只保留在当前窗口。');}
  }
  async function attach(files:File[]) {
    if(locked.current||!files.length)return;
    locked.current=true;setBusy(true);
    const added:OutputAttachment[]=[];
    try{
      for(const file of files)added.push(await saveOutputFile(projectId,file));
      const current=alive.current?latest.current:readTaskInputDraft(localStorage,storageKey);
      const attachments=validateTaskAttachments([...(current.attachments??[]),...added]);
      update(newTaskInputDraft(current.text,attachments));
    }catch(cause){
      await Promise.allSettled(added.map(file=>removeOutputFile(projectId,file.id)));
      if(alive.current)setError(cause instanceof Error?cause.message:'附件保存失败。');
    }finally{locked.current=false;if(alive.current)setBusy(false);}
  }
  async function writeback() {
    if (locked.current) return;
    locked.current=true;setBusy(true);setError('');setNotice('');
    try {
      const snapshot=(await api.listProjects()).find(project=>project.project.id===projectId && !project.project.deletedAt);
      if (!snapshot) throw Error('项目已不存在。');
      const title=await writeProjectResultToNote(snapshot,taskId,itemId,destination||undefined);
      if (alive.current) {
        setNotice('成果已写入「'+title+'」。');
      }
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : '写回原笔记失败。');
    } finally {
      locked.current=false;
      if (alive.current) setBusy(false);
    }
  }
  async function submit(send:boolean) {
    if (locked.current || send && pendingAgentChange || (!hasTaskInput(latest.current) && !(send && annotationText))) return;
    locked.current=true;setBusy(true);setError('');setNotice('');
    choose(false);
    const submitted=latest.current,inputId=send?submissionInputId(submitted.id):submitted.id;
    let saved=false,delivered=false;
    try{
      const text=send && annotationText ? [submitted.text.trim(),annotationText].filter(Boolean).join('\n\n') : submitted.text;
      if(send && suggestion?.quote && text.length>5000)throw Error('修改版和要求合计超过 5000 字，请缩短后再发。');
      if(send && annotationText && text.length>5000)throw Error('回复和所选批注共超过 5000 个字符，请缩短回复或移除部分批注。');
      if(send&&!annotationText&&!quoted&&!submitted.attachments?.length){
        const agentId=selectedAgent||branch.row.session?.agentId||branch.node.agentId||branch.item?.suggestedAgentId||
          (!branch.item&&(branch.task.noteWork?.agentId||branch.task.scheduleDispatch?.agentId));
        const agentConnectionId=(selectedAgent?branch.row.snapshot.runtimeConnections?.[selectedAgent]?.connectionId:
          branch.row.session?.runtime?.connection?.connectionId)||
          branch.row.snapshot.agents.find(a=>a.id===agentId)?.runtimeConnection?.connectionId;
        const origin={projectId,taskId,itemId,agentConnectionId};
        const question=ask?.(text,origin,branch.title);
        const direct=!ask&&directQuestion.ask(text,origin,branch.title);
        if(question||direct){
          if(direct){
            const result=await direct;
            if(alive.current)setNotice(result.text);
          }else await question;
          try{clearTaskInputDraft(localStorage,storageKey,submitted)}catch{/* No task write to retry. */}
          if(alive.current&&latest.current===submitted){
            const blank=newTaskInputDraft();latest.current=blank;setDraft(blank);
          }
          return;
        }
      }
      directQuestion.clear();
      const result=await api.addTaskInput(projectId,taskId,text,inputId,submitted.attachments,{itemId,personal:!send,...(send && annotationText && annotations?.source && {annotationSource:annotations.source})});
      if(!result.ok)throw Error(result.message || '记录保存失败。');
      saved=true;
      if(submitted.text.trim())void rememberInput(inputId,submitted.text);
      if(send){
        const expected=currentTaskExecution(branch.row.snapshot,taskId,itemId).identity;
        await sendProjectSpaceTaskInput(api,projectId,taskId,itemId,inputId,expected,selectedAgent);
        delivered=true;
        for(const mark of annotations?.marks ?? [])annotations?.remove(mark.id);
      }
      // The submitted input owns its durable receipt state in the conversation.
      if(!send && alive.current)setNotice('个人记录已保存。');
    }catch(cause){
      if(alive.current){
        const message=cause instanceof Error?cause.message:'操作未完成。';
        setError(message);
        onSetup?.(message);
      }
    }
    finally{
      if(saved && (!annotationText || delivered)){
        // A failed dispatch is retryable from its saved timeline entry, using the same input ID.
        try{clearTaskInputDraft(localStorage,storageKey,submitted);}catch{ /* A repeated save uses the same ID. */ }
        if(alive.current){const blank=newTaskInputDraft();latest.current=blank;setDraft(blank);}
        try{await refreshProjects();}catch{if(alive.current)setError('记录已保存，任务列表暂未同步。');}
      }
      locked.current=false;if(alive.current)setBusy(false);
    }
  }
  const canSend=!branch.task.manualClosure && !pendingAgentChange && !busy && (hasTaskInput(draft) || !!annotationText);
  const attachments=!!draft.attachments?.length && <ul className="qps-draft-files">{draft.attachments.map(file=><li key={file.id}>{file.name}
      <button type="button" aria-label={'移除 '+file.name} disabled={busy} onClick={()=>update(newTaskInputDraft(draft.text,draft.attachments?.filter(f=>f.id!==file.id)))}><Icon name="close" size={12}/></button></li>)}</ul>;
  const feedback=<>
    {experience && <ExperienceSavedNotice key={experience.id} receiptId={experience.id} label={experience.label} dismiss={()=>setExperience(undefined)}/>}
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  </>;
  // Store the full, editable text in the existing task draft. Fold only an
  // exact match of this reply's revision. A changed revision never silently
  // replaces a draft, and a project reading the same draft can see it all.
  const prefix=suggestion?.quote?suggestion.text+'\n\n':'';
  const quoted=prefix&&draft.text.startsWith(prefix)?prefix:'';
  const following=draft.text.slice(quoted.length);
  if(comment) return <div className="qpc-chat qr-note-chat-composer">
    {suggestion && !busy && !hasTaskInput(draft) && !annotationText &&
      (prefix.length>5000?<small>修改版超过单次追问限额，请摘录要改的部分。</small>:
      <button className="qfc-light" type="button" title="填入追问框，确认后再发送" onClick={()=>{
        if(locked.current || hasTaskInput(latest.current))return;
        update(newTaskInputDraft(prefix||suggestion.text));
        field.current?.focus();
      }}><Icon name={suggestion.icon} size={14}/>{suggestion.label}</button>)}
    <ChatComposer onSend={()=>{if(canSend)void submit(true);}}
      field={{ref:field,'aria-label':'追问',placeholder:quoted?'还想怎么改？':'继续追问，或补充资料…',value:following,disabled:busy,maxLength:Math.max(0,5000-quoted.length),
        onChange:e=>update(newTaskInputDraft(quoted+e.target.value,draft.attachments))}}
      before={<>{quoted&&suggestion?.quote&&<ChatRevisionQuote text={suggestion.quote} onRemove={()=>{
        if(!busy){update(newTaskInputDraft(following,draft.attachments));field.current?.focus();}
      }}/>}<HtmlAnnotationChips disabled={busy}/>{attachments}</>}
      actions={<>
        <ChatAgent/><TemporaryButton/>
        <input hidden ref={fileInput} type="file" multiple onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void attach(files);}}/>
        <button type="button" className="qpc-plus" aria-label="添加附件" title="添加附件" disabled={busy}
          onClick={()=>fileInput.current?.click()}><Icon name="plus" size={17}/></button>
      </>}
      send={<ChatSendButton aria-label="发送追问" disabled={!canSend}/>}/>
    {feedback}
  </div>;
  const recipient=selectedAgent || branch.row.session?.agentId || branch.node.agentId;
  const transferring=!!selectedAgent&&!!branch.row.session&&selectedAgent!==branch.row.session.agentId;
  const recipientName=planAgents?.get(recipient??'') || branch.row.snapshot.agents.find(a=>a.id===recipient)?.name || recipient;
  const local=!!ask && !draft.attachments?.length && !annotationText && isLocalOnly(draft.text);
  const choices=planAgents && Array.from(planAgents.entries());
  const label=local?'本机提问':transferring?'转交给 '+recipientName+' 并发送':hasReply && recipientName && !pendingAgentChange ? '追问 '+recipientName : recipientName ? '发给 '+recipientName : '发给 AI';
  const waiting=running && hasReply && !local && !transferring;
  const canFollow=!!follow && !annotationText && !busy && !local && !transferring;
  function newTask(parallel=false){
    if(!canFollow || locked.current)return;
    choose(false);
    follow?.(latest.current,parallel);
  }
  return <form className="qps-task-composer" data-slot="prompt-box" aria-label="任务记录编辑框" aria-busy={busy}
    onSubmit={e=>{e.preventDefault();void submit(false);}}>
    <HtmlAnnotationChips disabled={busy}/>
    <ExperienceHint host={field} text={draft.text} projectId={projectId}/>
    <PromptField ref={field} rows={2} aria-label="记录进展或补充任务要求" placeholder={annotationText?'补充这次批注的要求…':waiting?'等待本轮回复时，可以派新任务或记给自己…':hasReply?'继续追问，或用上面的回复派新任务…':'记录进展，或把要求发给 AI…'} disabled={busy} value={draft.text}
      onChange={e=>update(newTaskInputDraft(e.target.value,draft.attachments))}
      onKeyDown={event=>{
        if (event.key!=='Enter' || event.shiftKey || event.altKey || event.nativeEvent.isComposing || event.keyCode===229) return;
        event.preventDefault();
        if (event.repeat) return;
        if (event.ctrlKey || event.metaKey) void submit(false);
        else if (canFollow && hasReply && hasTaskInput(latest.current)) {
          choose(true);
          routeButton.current?.focus();
        } else if (canSend && !waiting) void submit(true);
      }}/>
    {attachments}
    {choosing && <p className="qps-choose" role="status">{waiting?'原会话正在执行，可以另派新任务。':'请选择发送方式。追问沿用原会话，派新任务可以重新分工。'}</p>}
    <div className="qps-task-compose-actions" onKeyDown={e=>{
      if(choosing && e.key==='Escape'){e.stopPropagation();e.preventDefault();choose(false);field.current?.focus();}
    }}><input hidden ref={fileInput} type="file" multiple onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void attach(files);}}/>
      <ChatAgent/><TemporaryButton/>
      <button type="button" aria-label="添加附件" title="添加附件" disabled={busy} onClick={()=>fileInput.current?.click()}><Icon name="attachment" size={16}/></button>
      {sources.length>1 && <select aria-label="写回目标笔记" value={destination} onChange={e=>setDestination(e.target.value)} disabled={busy}>
        <option value="">选择来源笔记</option>{sources.map(id=><option key={id} value={id}>{library.notes.find(note=>note.id===id)?.title || '来源笔记已不可用'}</option>)}
      </select>}
      {!!sources.length && <button type="button" disabled={busy || (sources.length>1 && !destination)} onClick={()=>void writeback()}>写回原笔记</button>}
      <button type="submit" disabled={busy||!hasTaskInput(draft)}>记给自己</button>
      {follow && !annotationText && !local && !transferring && <div className="qps-assign">
        <button ref={routeButton} type="button" disabled={!canFollow} onClick={()=>newTask()}
          title="在同一项目派新任务，可以自动安排或指定执行者"><Icon name="merge" size={15}/>派新任务</button>
        {choices && choices.length>1 && <button type="button" disabled={!canFollow} onClick={()=>newTask(true)}
          title={'可选 '+choices.map(([,name])=>name).join('、')+'，共同交付一份结果'}>
          <span className="qps-available" aria-hidden="true">{choices.slice(0,3).map(([id,name])=>
            <AgentLogo key={id} size={16} agent={branch.row.snapshot.agents.find(a=>a.id===id)??{id,name,color:'var(--qr-muted)'}}/>)}</span>
          并行分工</button>}
      </div>}
      {!waiting && <PromptButton type="button" className="qps-send" size={15} aria-label={local?label:'提交给 AI · '+label}
        title={pendingAgentChange?'请先点击播放，启动所选 Agent':label}
        disabled={!canSend} onClick={()=>void submit(true)}>{label}</PromptButton>}
    </div>
    {feedback}
  </form>;
}
