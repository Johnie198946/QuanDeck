import {useEffect, useRef, useState} from 'react';
import {blankNote} from '../../src/components/knowledge/noteDraft';
import {mutateKnowledge} from '../../src/data/knowledgeStore';
import {readWorkbenchTaskBrief, workbenchBriefLabels, type WorkbenchBriefProposal} from '../../src/data/workbenchTaskBrief';
import {desktopHost} from '../../src/integration/desktop';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {analysisNoteId} from './projectAnalysisNotes';
import {ProjectAssistantRequest} from './projectAssistantRequest';
import {ReviewDialogFrame} from './MonitorReviewDialog';
import {blankPart, briefBook, briefKey, type BriefSection} from './taskBriefData';

export type TaskStartPreparation = {
  basis:string;
  missing:BriefSection[];
  start:()=>Promise<void>;
};

export function TaskStartDraft({projectId,taskId,itemId,title,preparation,onClose}:{
  projectId:string;taskId:string;itemId?:string;title:string;preparation:TaskStartPreparation;onClose:()=>void;
}) {
  const {api}=useWorkdeck();
  const [draft,setDraft]=useState<WorkbenchBriefProposal>();
  const [generating,setGenerating]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const request=useRef<ProjectAssistantRequest | undefined>(undefined);
  const submitting=useRef(false);
  const {missing,basis}=preparation;
  const limits={background:1600,plan:2000,deliverable:8000};

  async function generate() {
    const native=desktopHost()?.draftWorkbenchBrief;
    if (!native) {
      setGenerating(false);
      setError('当前客户端无法请求 AI 草案。');
      return;
    }
    const operation=new ProjectAssistantRequest();
    request.current=operation;
    setGenerating(true);
    setError('');
    try {
      const next=await operation.invoke(requestId=>native({requestId,projectId,taskId,itemId,basis}));
      if (request.current!==operation) return;
      if (next.basis!==basis || missing.some(section=>!next.fields[section]?.trim())) throw Error('AI 返回的草案不完整，请重试。');
      setDraft(next);
    } catch (cause) {
      if (request.current===operation) setError(cause instanceof Error?cause.message:'草案生成失败。');
    } finally {
      if (request.current===operation) {request.current=undefined;setGenerating(false);}
    }
  }

  useEffect(()=>{
    // Let Strict Mode's development replay dispose of the first mount before starting native work.
    const timer=window.setTimeout(()=>void generate(),0);
    return ()=>{
      clearTimeout(timer);
      const operation=request.current;
      request.current=undefined;
      if (operation) void operation.stop().catch(()=>{});
    };
  },[]);

  async function stopDraft() {
    const operation=request.current;
    if (operation && !await operation.stop()) throw Error('暂时无法停止 AI 拟稿，请稍等。');
  }

  function cancel() {
    if (submitting.current) return;
    if (!request.current) {onClose();return;}
    submitting.current=true;
    setBusy(true);
    void stopDraft().then(onClose).catch(cause=>{
      setError(cause instanceof Error?cause.message:'停止失败，请重试。');
      setBusy(false);
      submitting.current=false;
    });
  }

  async function launch(save:boolean) {
    if (submitting.current || (save && (generating || (missing.length>0 && !draft)))) return;
    submitting.current=true;
    setBusy(true);
    setError('');
    try {
      await stopDraft();
      if (save && draft) {
        const snapshot=(await api.listProjects()).find(project=>project.project.id===projectId&&!project.project.deletedAt);
        if (!snapshot) throw Error('项目已不存在。');
        await mutateKnowledge(library=>{
          const current=readWorkbenchTaskBrief(snapshot,library,taskId,itemId,true);
          if (current?.basis!==draft.basis) throw Error('任务字段已有变化。请关闭后重新打开草案。');
          const id=analysisNoteId(projectId);
          let note=library.notes.find(entry=>entry.id===id) as ReturnType<typeof blankNote> & {projectTaskBriefs?: ReturnType<typeof briefBook>} | undefined;
          if (note?.archivedAt || library.deletedNoteIds?.includes(id)) throw Error('项目分析笔记已移除。');
          if (!note) {
            note={...blankNote(id),title:snapshot.project.name+' · 项目分析'};
            library.notes.push(note);
          }
          const book=note.projectTaskBriefs??{};
          const key=briefKey(taskId,itemId);
          const parts={...book[key]};
          for (const section of missing) {
            const text=draft.fields[section]?.trim();
            if (!text || text.length>limits[section]) throw Error(workbenchBriefLabels[section]+'的内容无效。');
            const part=parts[section]??blankPart;
            parts[section]={...part,text,version:part.version+1};
          }
          note.projectTaskBriefs={...book,[key]:parts};
        });
      }
      onClose();
      await preparation.start();
    } catch(cause) {
      setError(cause instanceof Error?cause.message:'无法启动任务。');
      setBusy(false);
      submitting.current=false;
    }
  }

  return <ReviewDialogFrame title="启动前确认" caption={title} close={cancel} className="qps-start-draft">
    <div className="qps-start-draft-content" aria-busy={generating}>
      {generating && <p role="status">AI 正在准备任务草案…</p>}
      {draft && missing.map(section=><label key={section}>
        <strong>{workbenchBriefLabels[section]}</strong>
        <textarea rows={4} maxLength={limits[section]} disabled={busy} value={draft.fields[section]??''}
          onChange={event=>setDraft({...draft,fields:{...draft.fields,[section]:event.target.value}})}/>
      </label>)}
      {error&&<p role="alert">{error}</p>}
    </div>
    <footer className="qps-start-draft-actions">
      <button type="button" disabled={busy} onClick={()=>void launch(false)}>跳过草案并启动</button>
      {error && !draft && <button type="button" disabled={generating||busy} onClick={()=>void generate()}>重试拟稿</button>}
      <button type="button" className="qmr-primary" disabled={busy||generating||missing.some(section=>!draft?.fields[section]?.trim())}
        onClick={()=>void launch(true)}>确认并启动</button>
    </footer>
  </ReviewDialogFrame>;
}
