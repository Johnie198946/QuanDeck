import { localValues } from '../../integration/protectedStorage';
import { OutcomeProjectPicker } from '../../../ui/workbench/OutcomeProjectPicker';
import { useRef, useState, type ReactNode } from 'react';
import { KNOWLEDGE_FILES } from '../../data/knowledgeNotes';
import { usedKnowledgeFiles } from '../../data/deleteKnowledgeNote';
import { readKnowledge, saveNoteTodoOutcome } from '../../data/knowledgeStore';
import type { NoteTodo } from '../../data/noteTodos';
import { saveOutputFile, removeOutputFile } from '../../data/outputFiles';
import { draftRevision, withOutcomeLock, outcomeDraftKey, readOutcomeDraft, type OutcomeDraft } from '../../data/scheduleOutcomeDraft';
import type { ClosingProgress } from '../../data/scheduleProgress';
import type { OutputAttachment, Snapshot } from '../../data/types';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ScheduleFilePicker } from './ScheduleFilePicker';
import { clearProgressDraft, progressDraft } from './ScheduleProgressLog';

type Props = {
  projects: Snapshot[]; onClose: () => void; onSaved?: () => void;
} & ({ noteId: string; todo: NoteTodo } | {
  entryKey: string; title: string; currentResult: string; completed: boolean;
  submitPlan: (result: string, progress?: ClosingProgress) => Promise<void>;
});

export function ScheduleOutcomeDialog(props: Props) {
  const {projects,onClose} = props;
  const note = 'todo' in props ? props : undefined;
  const todo = note?.todo;
  const entryKey = 'entryKey' in props ? props.entryKey : 'note:' + props.noteId + ':' + props.todo.id;
  const key = outcomeDraftKey(entryKey);
  const [draft,setDraft] = useState<OutcomeDraft>(() => readOutcomeDraft(key) ?? {
    text: 'currentResult' in props ? props.currentResult : todo?.outcome?.text ?? '',
    url: todo?.outcome?.url ?? '', projectId:todo?.outcome?.projectId ?? '', purpose:todo?.outcome?.purpose ?? '',
    files:[], expectedAt:todo?.outcome?.at ?? null,
  });
  const [initialRevision] = useState(() => draftRevision(key));
  const revision = useRef(initialRevision);
  const current = useRef(draft);
  const locked = useRef(false);
  const [busy,setBusy] = useState(false), [error,setError] = useState('');
  const completing = 'completed' in props ? !props.completed : !todo?.completedAt;
  const newerOutcome = note && draft.expectedAt !== (todo?.outcome?.at ?? null);
  const label = completing ? '保存并完成日程' : '保存';
  const title = todo?.outcome ? '编辑结果' : '记录结果';

  function update(patch: Partial<OutcomeDraft>) {
    if (draftRevision(key) !== revision.current) {
      setError('草稿已在其他窗口更新，请收起后重新打开。'); return false;
    }
    const next = {...current.current, ...patch, revision:crypto.randomUUID()};
    try {
      localValues.setItem(key, JSON.stringify(next)); revision.current = next.revision;
      current.current = next; setDraft(next); setError(''); return true;
    } catch {
      if (!patch.files) {current.current = next; setDraft(next);}
      setError('本机空间不足。请在离开前保存结果。'); return false;
    }
  }
  async function addFiles(files: File[]) {
    if (locked.current || !files.length) return;
    const added: OutputAttachment[] = [];
    locked.current = true; setBusy(true);
    try {
      if ((todo?.outcome?.files?.length ?? 0) + current.current.files.length + files.length > 20) throw Error('每份结果最多 20 个文件');
      for (const file of files) added.push(await saveOutputFile(KNOWLEDGE_FILES,file));
      if (!update({files:[...current.current.files,...added]})) throw Error('文件未能加入，请重新打开草稿后再试');
    } catch (cause) {
      await Promise.allSettled(added.map(f=>removeOutputFile(KNOWLEDGE_FILES,f.id)));
      setError(cause instanceof Error ? cause.message : '材料未能保存');
    } finally { locked.current=false; setBusy(false); }
  }
  async function removeFile(file: OutputAttachment) {
    if (locked.current) return;
    locked.current = true; setBusy(true);
    try {
      await withOutcomeLock(key,async () => {
        const used = usedKnowledgeFiles(await readKnowledge());
        if (!update({files: current.current.files.filter(f=>f.id!==file.id)})) return;
        if (!used.has(file.id)) await removeOutputFile(KNOWLEDGE_FILES,file.id);
      });
    } catch {setError('材料移除失败，请重试');}
    finally {locked.current=false;setBusy(false);}
  }
  async function submit() {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError('');
    try {
      await withOutcomeLock(key,async () => {
        const savedRevision = revision.current;
        if (draftRevision(key) !== savedRevision) throw Error('草稿已在其他窗口更新，请收起后重新打开。');
        const progress = progressDraft(entryKey);
        if ('submitPlan' in props) await props.submitPlan(draft.text, progress);
        else {
          await saveNoteTodoOutcome(props.noteId,props.todo.id,{
            text:draft.text,url:draft.url,finish:true,
            projectId:draft.projectId,purpose:todo?.outcome?.purpose ?? draft.purpose,
            appendFiles:draft.files.filter(f=>!todo?.outcome?.files?.some(saved=>saved.id===f.id)),expectedAt:draft.expectedAt,progress,
          });
        }
        if (progress) clearProgressDraft(entryKey,progress.id);
        if (draftRevision(key) === savedRevision) localStorage.removeItem(key);
      });
      (props.onSaved ?? onClose)();
    } catch (cause) {setError(cause instanceof Error ? cause.message : '保存失败，请重试');}
    finally {locked.current=false; setBusy(false);}
  }
  const disabled = !draft.text.trim() && !draft.url.trim() && !draft.files.length && !todo?.outcome?.files?.length;
  const fields: ReactNode = <>
    {newerOutcome && <p role="status" className="qh-shelf-purpose">
      这份结果在别处更新了。最新记录为「{todo?.outcome?.text || todo?.outcome?.url || '材料已调整'}」。
      <button type="button" className="qd-link" onClick={()=>update({expectedAt:todo?.outcome?.at ?? null})}>保留我的草稿并继续</button>
    </p>}
    <label>结果说明
      <textarea autoFocus rows={3} maxLength={2000} value={draft.text} onChange={e=>update({text:e.target.value})}
        placeholder="写下结论、拿到的材料，或保存位置"/>
    </label>
    {note && (<div className="qr-outcome-materials">
      <div className="qr-outcome-links">
        <label>材料链接（可选）<input type="url" value={draft.url} onChange={e=>update({url:e.target.value})} maxLength={2048} placeholder="https://"/></label>
        <OutcomeProjectPicker projects={projects} value={draft.projectId} disabled={busy} onChange={projectId => update({ projectId })}/>
      </div>
      <div className="qr-outcome-files"><ScheduleFilePicker disabled={busy} onFiles={addFiles}/>
        {!!todo?.outcome?.files?.length && <p>{todo.outcome.files.map(f=>f.name).join(' · ')}</p>}
        {draft.files.map(file=><div key={file.id}>{file.name} <button type="button" disabled={busy} aria-label={'移除 '+file.name} onClick={()=>void removeFile(file)}>移除</button></div>)}</div>
    </div>)}
  </>;
  return <ConfirmDialog outcome className="qh-outcome-dialog" title={title} text=''
    confirmLabel={label} busy={busy} error={error} onClose={()=>{if(!busy)onClose();}} onConfirm={()=>void submit()} confirmDisabled={disabled || newerOutcome}>
    {fields}
  </ConfirmDialog>;
}
