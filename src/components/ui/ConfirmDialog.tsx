import { useId, type ReactNode } from 'react';
import { Icon } from './Icon';
import { DialogCloseButton, ModalDialog } from './ModalDialog';

interface ConfirmDialogProps {
  title: string; text: ReactNode; confirmLabel: string;
  onConfirm: () => void; onClose: () => void;
  busy?: boolean; error?: string; subject?: string; children?: ReactNode;
  confirmDisabled?: boolean; destructive?: boolean | 'discard'; outcome?: boolean; className?: string;
}

export function ConfirmDialog({
  title, text, confirmLabel, onConfirm, onClose, busy, error, subject, children, confirmDisabled, destructive, outcome, className
}: ConfirmDialogProps) {
  const titleId = useId(), detailId = useId();
  return <ModalDialog className={['qd-discussion-dialog qd-confirm-dialog', !children && !outcome && !destructive && 'qd-confirm-short', destructive && 'qd-delete-task-dialog', outcome && 'qr-outcome-modal', className].filter(Boolean).join(' ')}
    aria-labelledby={titleId} aria-describedby={text ? detailId : undefined} onDismiss={onClose}
    busy={busy} dismissOnBackdrop={!!destructive || (!children && !outcome)} initialFocus={outcome ? 'textarea' : destructive ? 'footer > .ghost' : undefined}>
    {destructive === true && <span className="qd-delete-emblem" aria-hidden="true"><Icon name="trash" size={20}/></span>}
    <header>{(outcome || destructive === true) && <DialogCloseButton label={destructive ? '关闭删除确认' : '关闭结果窗口'} size={17}
      className={destructive ? 'qd-delete-dialog-close' : 'qr-outcome-close'} disabled={busy} onClick={onClose}/>}
      <h2 id={titleId}>{title}</h2></header>
    {subject && <p className="qd-delete-subject">{subject}</p>}
    {text && <p className="qd-dialog-description" id={detailId}>{text}</p>}
    {children}
    {error && <p className="qd-delete-error" role="alert">{error}</p>}
    <footer><button type="button" className="qd-btn ghost" disabled={busy} onClick={onClose}>取消</button>
      <button type="button" className="qd-btn primary" disabled={busy || confirmDisabled} onClick={onConfirm}>{confirmLabel}</button></footer>
  </ModalDialog>;
}
