import {ExperienceHint} from '../../../ui/workbench/ExperienceHint';
import { useId, useRef, type ReactNode } from 'react';
import { ModalDialog, DialogCloseButton } from '../ui/ModalDialog';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  experience?:{projectId?:string; sourceId?:string; text:string};
}

export function HomeRecordDialog({ title, onClose, children, className,experience }: Props) {
  const heading=useRef<HTMLElement>(null);
  const titleId = useId();

  return <ModalDialog className={['qh-record-dialog', className].filter(Boolean).join(' ')}
    aria-labelledby={titleId} onDismiss={onClose} dismissOnBackdrop>
    <header ref={heading} className="qh-record-dialog-head">
      <h2 id={titleId}>{title}</h2>
      {experience && <ExperienceHint host={heading} selector="h2" titleSelector="h2" title={title} {...experience}/>}
      <DialogCloseButton label="关闭详情" onClick={onClose}/>
    </header>
    <div className="qh-record-dialog-body">{children}</div>
  </ModalDialog>;
}
