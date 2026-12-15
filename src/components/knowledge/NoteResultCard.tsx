import {useId,type ComponentProps,type ReactNode} from 'react';
import {Icon} from '../ui/Icon';

type Props = ComponentProps<'li'> & {
  resultKind:'answer'|'task'; label:string; icon?:ComponentProps<typeof Icon>['name']; title:string; metadata?:ReactNode; status?:ReactNode;
  contextTitle?:string; excerpt?:string; expanded:boolean; onSelect:()=>void;
};

export function NoteResultCard({resultKind,label,icon='message',title,contextTitle,metadata,status,excerpt,expanded,onSelect,children,...props}:Props) {
  const panel=useId();
  return <li {...props} className="qnr-record" data-expanded={expanded} data-result-kind={resultKind}>
    <button type="button" className="qnr-record-head" title={contextTitle} aria-description={contextTitle} onClick={onSelect} aria-expanded={expanded} aria-controls={expanded ? panel : undefined}>
      <span className="qnr-meta"><span className="qnr-kind"><Icon name={icon} size={13}/>{label}</span>{metadata}</span>
      {status}
      {title && <strong>{title}</strong>}
      {!expanded && excerpt && <span className="qnr-excerpt">{excerpt}</span>}
      <Icon name="chevron-down" size={16}/>
    </button>
    {expanded && <div id={panel} className="qnr-record-body">{children}</div>}
  </li>;
}

export function ContinueInComments({onOpen}:{onOpen:(trigger:HTMLButtonElement)=>void}) {
  return <button type="button" className="qr-message-comment" onClick={event=>onOpen(event.currentTarget)}>
    <Icon name="message" size={14}/>在批注中继续
  </button>;
}
