import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';

export function CollectionDialog({title,children,onClose,busy=false}:{title:string;children:ReactNode;onClose:()=>void;busy?:boolean}) {
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element=dialog.current;
    element?.showModal();
    return ()=>element?.close();
  },[]);
  return createPortal(<dialog ref={dialog} className="qsc-dialog" aria-label={title}
    onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <div className="qsc-dialog-head"><h3>{title}</h3>
      <button data-qd-dismiss type="button" className="qsc-close" disabled={busy} aria-label="关闭资料窗口" onClick={onClose}><Icon name="close" size={17}/></button>
    </div>
    {children}
  </dialog>,document.body);
}
