import {useRef,type ReactNode} from 'react';

export function TaskOptions({children,label='更多任务操作'}:{children:ReactNode;label?:string}) {
  // Close the popover before a confirmation takes focus. Its return target
  // must remain visible, even when the action lives in a collapsed menu.
  const trigger=useRef<HTMLElement>(null);
  return <details className="qps-task-options">
    <summary ref={trigger} aria-label={label} title={label}>
      <span aria-hidden="true">•••</span>
    </summary>
    <div className="qps-task-options-panel" aria-label={label} onClickCapture={event=>{
      if(!(event.target instanceof Element) || event.target.closest('button:enabled')?.parentElement!==event.currentTarget)return;
      event.currentTarget.closest('details')!.open=false;
      trigger.current?.focus({preventScroll:true});
    }}>{children}</div>
  </details>;
}
