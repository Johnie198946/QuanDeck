import {captureSpokenExperience} from '../../src/data/experienceEvidence';
import {ExperienceHint} from './ExperienceHint';
import {ExperienceSavedNotice} from './ExperienceSavedNotice';
import {taskKey} from '../../src/data/collaboration';
import {deliveryReview,directAcceptanceCommand,isApprovalReply} from '../../src/data/deliveryReview';
import {readKnowledge} from '../../src/data/knowledgeStore';
import {readWorkbenchTaskBrief} from '../../src/data/workbenchTaskBrief';
import {analysisAdmission} from './analysisTaskExecution';
import type {TaskStartPreparation} from './TaskStartDraft';
import { useEffect, useRef, useState } from 'react';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { Icon } from '../../src/components/ui/Icon';
import { clearTaskInputDraft, hasTaskInput, newTaskInputDraft, readTaskInputDraft, storeTaskInputDraft, type TaskInputDraft } from '../../src/data/taskInput';
import { saveOutputFile, removeOutputFile } from '../../src/data/outputFiles';
import { validateTaskAttachments } from '../../src/data/taskAttachments';
import type { OutputAttachment } from '../../src/data/types';
import type { ProjectBranch } from './projectBranches';
import { sendProjectSpaceTaskInput } from './projectSpaceTaskSend';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import {isWritebackRequest, writebackNotes, writeProjectResultToNote} from './projectNoteWriteback';
import { submissionInputId } from './projectSpaceTaskActivity';

export function ProjectSpaceTaskComposer({branch,onSetup,onPrepare,pendingAgentChange}:{branch:ProjectBranch;pendingAgentChange?:boolean;onSetup?:(message:string)=>void;onPrepare?:(preparation:TaskStartPreparation)=>void}) {
  const {api,refreshProjects}=useWorkdeck(), {taskId,itemId,projectId}=branch;
  const {library}=useKnowledgeLibrary();
  const sources=writebackNotes(branch.row.snapshot,taskId,itemId,library.notes);
  const display = branch.row.snapshot;
  const ledger = display.collaboration;
  const taskScope = taskKey(taskId,itemId);
  const candidate = ledger?.submissions.find(s => s.id===ledger.tasks[taskScope]?.latestSubmissionId && s.key===taskScope);
  const review = deliveryReview(display,candidate?.artifactId);
  const [destination,setDestination]=useState('');
  const storageKey='quandeck.task-activity.'+JSON.stringify([projectId,taskId,itemId??null]);
  const [draft,setDraft]=useState(()=>readTaskInputDraft(localStorage,storageKey));
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const fileInput=useRef<HTMLInputElement>(null),locked=useRef(false),alive=useRef(true);
  const latest=useRef(draft),field=useRef<HTMLTextAreaElement>(null);
  const [experience,setExperience]=useState<{id:string;label:string}>();
  async function rememberInput(id:string,text:string) {
    try {
      const result=await captureSpokenExperience({text,mode:'instruction',source:{
        id,kind:'task',projectId,taskId,title:branch.title,quote:text},context:{title:branch.title,previous:(itemId?display.orchestrations?.[taskId]?.items[itemId]?.inputs:branch.task.inputs)?.at(-1)?.text}});
      if(alive.current && result.receiptId)setExperience({id:result.receiptId,label:result.action==='save'?'已记住':'经验已更新'});
      if(alive.current && result.action==='unresolved')setError('请在经验目录选中要修改的经验。');
    } catch {if(alive.current)setError('任务记录已保存，经验保存失败。');}
  }
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  function update(next:TaskInputDraft) {
    latest.current=next;
    if(alive.current){setDraft(next);setError('');setNotice('');}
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
  async function writeback(clearPrompt=false) {
    if (locked.current) return;
    locked.current=true;setBusy(true);setError('');setNotice('');
    try {
      const snapshot=(await api.listProjects()).find(project=>project.project.id===projectId && !project.project.deletedAt);
      if (!snapshot) throw Error('项目已不存在。');
      const title=await writeProjectResultToNote(snapshot,taskId,itemId,destination||undefined);
      if (alive.current) {
        if (clearPrompt) update(newTaskInputDraft('',latest.current.attachments));
        setNotice('成果已写入「'+title+'」。');
      }
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : '写回原笔记失败。');
    } finally {
      locked.current=false;
      if (alive.current) setBusy(false);
    }
  }
  async function submit(send:boolean, confirmed=false) {
    if (locked.current || !hasTaskInput(latest.current)) return;
    if (send && isWritebackRequest(latest.current.text)) {
      await writeback(true);
      return;
    }
    locked.current=true;setBusy(true);setError('');setNotice('');
    const submitted=latest.current,inputId=send?submissionInputId(submitted.id):submitted.id;
    let saved=false;
    try{
      if (send && review?.reviewable && !submitted.attachments?.length && isApprovalReply(submitted.text)) {
        const result=await api.collaborate(directAcceptanceCommand(display,review.artifact.id,submitted.text,[],true));
        if(!result.ok)throw Error(result.message || '未能保存验收决定。');
        saved=true;
        if(alive.current)setNotice('已验收通过');
        return;
      }
      if (send && !confirmed && onPrepare && api.mode==='live') {
        const snapshot=(await api.listProjects()).find(project=>project.project.id===projectId&&!project.project.deletedAt);
        const task=snapshot?.tasks[taskId];
        if (snapshot && task && analysisAdmission(snapshot,task,undefined,itemId).mayStart) {
          const brief=readWorkbenchTaskBrief(snapshot,await readKnowledge(),taskId,itemId,true);
          if (brief && brief.missing.some(section=>section!=='plan')) {
            onPrepare({basis:brief.basis,missing:brief.missing.filter(section=>section!=='plan'),start:()=>submit(true,true)});
            return;
          }
        }
      }
      const result=await api.addTaskInput(projectId,taskId,submitted.text,inputId,submitted.attachments,{itemId,personal:!send});
      if(!result.ok)throw Error(result.message || '记录保存失败。');
      saved=true;
      if(submitted.text.trim())void rememberInput(inputId,submitted.text);
      if(send)await sendProjectSpaceTaskInput(api,projectId,taskId,itemId,inputId);
      if(alive.current)setNotice(send?'已收到执行回执。':'个人记录已保存。');
    }catch(cause){
      if(alive.current){
        const message=cause instanceof Error?cause.message:'操作未完成。';
        setError(message);
        onSetup?.(message);
      }
    }
    finally{
      if(saved){
        // A failed dispatch is retryable from its saved timeline entry, using the same input ID.
        try{clearTaskInputDraft(localStorage,storageKey,submitted);}catch{ /* A repeated save uses the same ID. */ }
        if(alive.current){const blank=newTaskInputDraft();latest.current=blank;setDraft(blank);}
        try{await refreshProjects();}catch{if(alive.current)setError('记录已保存，任务列表暂未同步。');}
      }
      locked.current=false;if(alive.current)setBusy(false);
    }
  }
  const closed=!!(branch.task.manualClosure || branch.task.completion || branch.tone==='done' || branch.status==='已取消');
  const writebackRequest=isWritebackRequest(draft.text);
  const approving=!!review?.reviewable && !draft.attachments?.length && isApprovalReply(draft.text);
  const canSend=(approving || writebackRequest || !closed && !pendingAgentChange) && !busy && hasTaskInput(draft);
  return <form className="qps-task-composer" aria-label="任务记录编辑框" aria-busy={busy}
    onSubmit={e=>{e.preventDefault();void submit(false);}}>
    <ExperienceHint host={field} text={draft.text} projectId={projectId}/>
    <textarea ref={field} rows={2} aria-label="记录进展或补充任务要求" placeholder="记录进展，或把要求发给 AI…" disabled={busy} value={draft.text}
      onChange={e=>update(newTaskInputDraft(e.target.value,draft.attachments))}
      onKeyDown={event=>{
        if (event.key!=='Enter' || event.shiftKey || event.altKey || event.nativeEvent.isComposing || event.keyCode===229) return;
        event.preventDefault();
        if (event.repeat) return;
        if (event.ctrlKey || event.metaKey) void submit(false);
        else if (canSend) void submit(true);
      }}/>
    {!!draft.attachments?.length && <ul className="qps-draft-files">{draft.attachments.map(file=><li key={file.id}>{file.name}
      <button type="button" aria-label={'移除 '+file.name} disabled={busy} onClick={()=>update(newTaskInputDraft(draft.text,draft.attachments?.filter(f=>f.id!==file.id)))}><Icon name="close" size={12}/></button></li>)}</ul>}
    <div className="qps-task-compose-actions"><input hidden ref={fileInput} type="file" multiple onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void attach(files);}}/>
      <button type="button" aria-label="添加附件" title="添加附件" disabled={busy} onClick={()=>fileInput.current?.click()}><Icon name="attachment" size={16}/></button>
      {sources.length>1 && <select aria-label="写回目标笔记" value={destination} onChange={e=>setDestination(e.target.value)} disabled={busy}>
        <option value="">选择来源笔记</option>{sources.map(id=><option key={id} value={id}>{library.notes.find(note=>note.id===id)?.title || '来源笔记已不可用'}</option>)}
      </select>}
      {!!sources.length && <button type="button" disabled={busy || (sources.length>1 && !destination)} onClick={()=>void writeback()}>写回原笔记</button>}
      <button type="submit" disabled={busy||!hasTaskInput(draft)}>记给自己</button>
      <button type="button" className="qps-send" aria-label={approving?'确认验收':'提交给 AI'} title={approving?'确认验收':pendingAgentChange && !writebackRequest ? "请先点击播放，启动所选 Agent" : "提交给 AI"} disabled={!canSend} onClick={()=>void submit(true)}><Icon name="send" size={15}/></button>
    </div>
    {experience && <ExperienceSavedNotice key={experience.id} receiptId={experience.id} label={experience.label} dismiss={()=>setExperience(undefined)}/>}
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  </form>;
}
