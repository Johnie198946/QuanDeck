import { Icon } from './Icon';
import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
export function ConfirmDialog({ title, text, confirmLabel, onConfirm, onClose, busy = false, error, subject, children, confirmDisabled = false, destructive = false, className }: { title: string; text: string; confirmLabel: string; onConfirm: () => void; onClose: () => void; busy?: boolean; error?: string; subject?: string; children?: ReactNode; confirmDisabled?: boolean; destructive?: boolean; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null), titleId = useId(), detailId=useId();
  const deletion=destructive;
  const outcome=className?.includes('qr-outcome-modal');
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; const dialog = ref.current; dialog?.showModal(); if (outcome) ref.current?.querySelector('textarea')?.focus({preventScroll:true}); else if(deletion)ref.current?.querySelector<HTMLButtonElement>('footer .ghost')?.focus({preventScroll:true}); return () => { dialog?.close(); if(previous?.isConnected)previous.focus({preventScroll:true}); }; }, []);
  return <dialog ref={ref} className={['qd-discussion-dialog', deletion && 'qd-delete-task-dialog', className].filter(Boolean).join(' ')} aria-labelledby={titleId} aria-describedby={text ? detailId : undefined} onCancel={event => { event.preventDefault(); event.stopPropagation(); if(!busy)onClose(); }}
    onClick={event=>{
      if(!deletion || busy || event.target!==event.currentTarget)return;
      const {left,right,top,bottom}=event.currentTarget.getBoundingClientRect();
      if(event.clientX<left || event.clientX>right || event.clientY<top || event.clientY>bottom)onClose();
    }}>
    {deletion && <span className="qd-delete-emblem" aria-hidden="true"><Icon name="trash" size={20}/></span>}
    <header>{(outcome || deletion) && <button data-qd-dismiss type="button" className={deletion?"qd-delete-dialog-close":"qr-outcome-close"} aria-label={deletion?"关闭删除确认":"关闭结果窗口"} disabled={busy} onClick={onClose}><Icon name="close" size={17}/></button>}<h2 id={titleId}>{title}</h2></header>
    {subject && <p className="qd-delete-subject">{subject}</p>}
    {text && <p className="qd-dialog-description" id={detailId}>{text}</p>}
    {children}
    {error && <p className="qd-delete-error" role="alert">{error}</p>}
    <footer><button type="button" className="qd-btn ghost" disabled={busy} onClick={onClose}>取消</button><button type="button" className="qd-btn primary" disabled={busy || confirmDisabled} onClick={onConfirm}>{confirmLabel}</button></footer>
  </dialog>;
}
