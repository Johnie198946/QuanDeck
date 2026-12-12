import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ModalDialog, DialogCloseButton } from '../../src/components/ui/ModalDialog';

export function CollectionDialog({title,children,onClose,busy=false}:{title:string;children:ReactNode;onClose:()=>void;busy?:boolean}) {
  return createPortal(<ModalDialog className="qsc-dialog" aria-label={title} onDismiss={onClose} busy={busy}>
    <div className="qsc-dialog-head"><h3>{title}</h3>
      <DialogCloseButton className="qsc-close" label="关闭资料窗口" size={17} disabled={busy} onClick={onClose}/>
    </div>
    {children}
  </ModalDialog>, document.body);
}
