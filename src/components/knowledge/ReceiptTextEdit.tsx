import { useState } from 'react';
import { mutateKnowledge } from '../../data/knowledgeStore';

export function ReceiptTextEdit({noteId,receiptId,original,working}:{
  noteId:string;receiptId:string;original:string;working?:string;
}) {
  const [draft,setDraft]=useState<{base?:string;text:string}>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function save() {
    if(!draft || busy || !draft.text.trim()) return;
    setBusy(true); setError('');
    try {
      await mutateKnowledge(library=>{
        const note=library.notes.find(item=>item.id===noteId && !item.archivedAt);
        if(!note || note.receiptEdits?.[receiptId]!==draft.base)
          throw Error('回执已有其他编辑，请取消后重新打开。');
        note.receiptEdits={...note.receiptEdits};
        if(draft.text===original) delete note.receiptEdits[receiptId];
        else note.receiptEdits[receiptId]=draft.text;
      },noteId);
      setDraft(undefined);
    } catch(cause) {
      setError(cause instanceof Error ? cause.message : '编辑未保存。');
    } finally { setBusy(false); }
  }
  return <>
    <button type="button" className="qd-link qnr-edit-link" onClick={()=>{setDraft({base:working,text:working??original});setError('');}}>编辑回执</button>
    {working!==undefined && <details className="qnr-origin"><summary>查看 Agent 原文</summary><pre>{original}</pre></details>}
    {draft && <div className="qnr-text-edit" onKeyDown={e=>e.stopPropagation()} onInput={e=>e.stopPropagation()} onPaste={e=>e.stopPropagation()} onCopy={e=>e.stopPropagation()}>
      <textarea autoFocus rows={8} aria-label="编辑这篇笔记中的回执" value={draft.text} disabled={busy}
        onChange={e=>setDraft({...draft,text:e.currentTarget.value})}/>
      <footer><button type="button" disabled={busy} onClick={()=>setDraft(undefined)}>取消</button>
        <button type="button" disabled={busy || !draft.text.trim()} onClick={()=>void save()}>保存回执</button></footer>
      {error && <p role="alert">{error}</p>}
    </div>}
  </>;
}
