import { useMemo } from 'react';
import { Icon, type IconName } from '../../src/components/ui/Icon';
import { formatInboxTime } from '../../src/data/projections/agentInboxData';
import type { ProjectBranch } from '../../src/data/projections/projectBranches';
import { projectSpaceLiveEvents } from './projectSpaceLiveEvents';
import './project-space-task-stream.css';

const streamStyles: Record<string, { kind: string; icon: IconName }> = {
  当前阶段: { kind: 'progress', icon: 'play' },
  执行阶段: { kind: 'submission', icon: 'chart' },
  进度回报: { kind: 'receipt', icon: 'inbox' },
  公开回复: { kind: 'reply', icon: 'message' },
};

export function ProjectSpaceTaskStream({branch}:{branch:ProjectBranch}) {
  const {row,taskId,itemId}=branch;
  const events=useMemo(()=>projectSpaceLiveEvents(row.snapshot,taskId,itemId,row.session),[row.snapshot,taskId,itemId,row.session]);
  return <details className="qps-stream">
    <summary aria-label={branch.title+'的实时进展'}>
      <span className="qps-stream-light" aria-hidden="true"/>
      <span className="qps-stream-label">实时进展</span>
      <span className="qps-stream-preview">{events[0]?.text || '等待执行回报'}</span>
      <Icon name="chevron-down" size={13}/>
    </summary>
    {events.length ? <ol aria-label="本轮执行事件" aria-live="polite" aria-relevant="additions text">{events.map(event=>{
      const {kind,icon}=streamStyles[event.label] ?? streamStyles.执行阶段;
      return <li key={event.id}><div><span className="qps-event-tag" data-kind={kind}><Icon name={icon} size={12}/>{event.label}</span>
        {event.at && <time dateTime={event.at}>{formatInboxTime(event.at)}</time>}</div>
        {kind==='reply' ? <p>{event.text}</p> : <p className="qps-stream-focus"><Icon name="dot" size={13}/><strong>{event.text}</strong></p>}
      </li>;
    })}</ol> : <p className="qps-stream-empty">执行中，尚未收到本轮的阶段记录。</p>}
  </details>;
}
