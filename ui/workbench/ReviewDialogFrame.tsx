import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ModalDialog, DialogCloseButton } from '../../src/components/ui/ModalDialog';
import './monitor-review.css';

export function ReviewDialogFrame({title,caption,close,large,children,className='',focusAnswer=false,busy=false}:{title:string;caption?:string;close:()=>void;large?:boolean;children:ReactNode;className?:string;focusAnswer?:boolean;busy?:boolean}){
  return createPortal(<ModalDialog className={'qmr-dialog qmr-frame'+(large?' qmr-large':'')+' '+className} aria-label={title}
    onDismiss={close} busy={busy} dismissOnBackdrop initialFocus={focusAnswer ? 'input:not(:disabled,[type=checkbox]),textarea:not(:disabled)' : undefined}
    onKeyDown={event=>{
      if(event.key!=='Escape' || event.defaultPrevented || event.nativeEvent.isComposing || !event.currentTarget.contains(event.target as Node))return;
      event.preventDefault();
      event.stopPropagation();
      if(!busy)close();
    }}
    >
    <header className="qmr-heading"><div><h2>{title}</h2>{caption && <p>{caption}</p>}</div>
      <DialogCloseButton label="关闭弹窗" autoFocus={!focusAnswer} disabled={busy} onClick={close}/></header>
    {children}
  </ModalDialog>, document.body);
}
