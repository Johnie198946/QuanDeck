import questionLimits from '../../desktop/app/question-limits.json';
import type { ComponentProps, ReactNode } from 'react';
import {PromptButton} from '../../src/components/ui/ai/PromptButton';
import {PromptField} from '../../src/components/ui/ai/PromptField';
import './chat-composer.css';

export function ChatComposer({ onSend, field, before, actions, send }: {
  onSend: () => void;
  field: ComponentProps<typeof PromptField>;
  before?: ReactNode;
  actions?: ReactNode;
  send: ReactNode;
}) {
  return <form className="qpc-composer" data-slot="prompt-box" onSubmit={event=>{event.preventDefault();onSend();}}>
    {before}
    <PromptField rows={1} maxLength={questionLimits.questionChars} {...field} onKeyDown={event=>{
      field.onKeyDown?.(event);
      if (event.defaultPrevented || event.key !== 'Enter' || event.shiftKey ||
          event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      event.preventDefault();
      if (!event.repeat) event.currentTarget.form?.requestSubmit();
    }}/>
    <div className="qpc-composer-actions">{actions}{send}</div>
  </form>;
}

export function ChatSendButton({ idle, ...props }: ComponentProps<'button'> & { idle?: boolean }) {
  return <PromptButton {...props} type="submit" className="qpc-send" glyph={idle?'plane':'send'}/>;
}
