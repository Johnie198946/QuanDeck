import {ExperienceHint} from '../../../ui/workbench/ExperienceHint';
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Icon } from '../ui/Icon';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  experience?:{projectId?:string; sourceId?:string; text:string};
}

export function HomeRecordDialog({ title, onClose, children, className,experience }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading=useRef<HTMLElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected && opener.checkVisibility()) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  return <dialog ref={ref} className={['qh-record-dialog', className].filter(Boolean).join(' ')}
    aria-labelledby={titleId}
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    }}>
    <header ref={heading} className="qh-record-dialog-head">
      <h2 id={titleId}>{title}</h2>
      {experience && <ExperienceHint host={heading} selector="h2" titleSelector="h2" title={title} {...experience}/>}
      <button type="button" data-qd-dismiss aria-label="关闭详情" onClick={onClose}><Icon name="close" size={18}/></button>
    </header>
    <div className="qh-record-dialog-body">{children}</div>
  </dialog>;
}
