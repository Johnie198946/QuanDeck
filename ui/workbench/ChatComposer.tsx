import questionLimits from '../../desktop/app/question-limits.json';
import type { ComponentProps, ReactNode } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import './chat-composer.css';

export function ChatComposer({ onSend, field, before, actions, send }: {
  onSend: () => void;
  field: ComponentProps<'textarea'>;
  before?: ReactNode;
  actions?: ReactNode;
  send: ReactNode;
}) {
  return <form className="qpc-composer" onSubmit={event=>{event.preventDefault();onSend();}}>
    {before}
    <textarea rows={1} maxLength={questionLimits.questionChars} {...field} onKeyDown={event=>{
      field.onKeyDown?.(event);
      if (event.defaultPrevented || event.key !== 'Enter' || event.shiftKey || event.repeat ||
          event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }}/>
    <div className="qpc-composer-actions">{actions}{send}</div>
  </form>;
}

export function ChatSendButton({ idle, ...props }: ComponentProps<'button'> & { idle?: boolean }) {
  return <button {...props} type="submit" className="qpc-send">
    <Icon name={idle ? 'plane' : 'arrow-right'} size={18}/>
  </button>;
}
