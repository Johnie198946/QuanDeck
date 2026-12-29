import { useId, type CSSProperties } from 'react';
import type { Snapshot } from '../../data/types';
import { getTaskIdentity, type TaskFamilyColor } from '../../data/taskIdentity';
import { taskShape, taskSignature, type TaskShapePart } from './task-icon-shapes';
import './task-icon.css';

// Family keys are persisted identities. Only the rendered pigment changes.
export const TASK_ICON_PALETTES: Readonly<Record<TaskFamilyColor, { name: string; stops: readonly [string, string] }>> = {
  red: { name: '深紫', stops: ['var(--qd-violet-deep)', 'var(--qd-violet-deep)'] },
  yellow: { name: '鸢尾紫', stops: ['var(--qd-violet)', 'var(--qd-violet-light)'] },
  green: { name: '深蓝', stops: ['var(--qd-blue-deep)', 'var(--qd-blue-deep)'] },
  blue: { name: '暮蓝', stops: ['var(--qd-blue)', 'var(--qd-blue)'] },
  purple: { name: '烟紫', stops: ['var(--qd-violet)', 'var(--qd-violet)'] },
  'red-purple': { name: '蓝紫渐变', stops: ['var(--qd-blue)', 'var(--qd-violet)'] },
  'blue-yellow': { name: '雾蓝渐变', stops: ['var(--qd-blue-light)', 'var(--qd-blue-deep)'] },
  'yellow-green': { name: '紫蓝渐变', stops: ['var(--qd-violet-light)', 'var(--qd-blue-deep)'] },
};

function Part({ part, paint }: { part: TaskShapePart; paint: string }) {
  return <path d={part.d} transform={part.transform} fill={part.stroke ? 'none' : paint} fillRule="evenodd" stroke={part.stroke ? paint : undefined} strokeWidth={part.stroke} strokeLinecap="round" strokeLinejoin="round" />;
}

/** A pure glyph renderer, also used by the design catalogue. No state or colour meaning. */
export function TaskGlyph({ shapeIndex, color, size = 20, label, className = '' }: {
  shapeIndex: number; color: TaskFamilyColor; size?: number; label?: string; className?: string;
}) {
  const gradientId = `task-paint-${useId().replace(/:/g, '')}`;
  const shape = taskShape(shapeIndex);
  const palette = TASK_ICON_PALETTES[color] ?? TASK_ICON_PALETTES.blue;
  const gradient = palette.stops[0] !== palette.stops[1];
  const paint = gradient ? `url(#${gradientId})` : palette.stops[0];
  const accessibility = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const };
  return <svg className={`qd-task-icon ${className}`} width={size} height={size} viewBox="-1 -1 26 26" style={{ '--task-family-color': palette.stops[0], color: palette.stops[0] } as CSSProperties}
    data-task-shape={shapeIndex} data-task-palette={color} focusable="false" {...accessibility}>
    {gradient && <defs><linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="22" y2="22"><stop offset="0%" stopColor={palette.stops[0]} /><stop offset="100%" stopColor={palette.stops[1]} /></linearGradient></defs>}
    <g transform={shape.generation ? 'translate(3.6 3.6) scale(.7)' : undefined}>{shape.parts.map((part, index) => <Part key={index} part={part} paint={paint} />)}</g>
    {shape.generation > 0 && taskSignature(shape.generation).map((part, index) => <Part key={`signature-${index}`} part={part} paint={paint} />)}
  </svg>;
}

/** Root tasks and their WorkItem roots resolve to one identity. Unknown entities get no fake mark. */
export function TaskIcon({ snapshot, taskId, workItemId, sessionId, subAgentId, size = 20, label, className }: {
  snapshot: Snapshot; taskId?: string; workItemId?: string; sessionId?: string; subAgentId?: string; size?: number; label?: string; className?: string;
}) {
  const identity = getTaskIdentity(snapshot, { taskId, workItemId, sessionId, subAgentId });
  if (!identity) return null;
  return <TaskGlyph shapeIndex={identity.shapeIndex} color={identity.color} size={size} label={label} className={className} />;
}
