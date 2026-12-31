import type { AgentLogoIdentity } from '../ui/AgentLogo';
import { AgentSelect, AUTO_AGENT } from '../ui/AgentSelect';
export { AUTO_AGENT };

export type TaskRoster = ReadonlyMap<string, string> & {
  identities?: readonly AgentLogoIdentity[];
};

export function filterRoster(available: TaskRoster, include: (id: string) => boolean): TaskRoster {
  return Object.assign(new Map([...available].filter(([id]) => include(id))), { identities: available.identities });
}

export function taskAgent(available: TaskRoster, id: string) {
  const name = available.get(id);
  if (!name) return;
  const saved = available.identities?.find(agent => agent.id === id);
  return { ...saved, id, name, color: saved?.color ?? 'var(--qr-muted)' };
}

// A fresh assignment supplies defaultId. A handoff or a manual plan requires
// one specific, live recipient and must never start another automatic task.
export function TaskAgentPicker({ available, defaultId, value, change, label, busy, placeholder, unavailable }: {
  available: TaskRoster;
  defaultId?: string;
  value: string;
  change: (id: string) => void;
  label: string;
  busy?: boolean;
  placeholder?: string;
  unavailable?: (id: string) => boolean;
}) {
  const agents = Array.from(available.keys(), id => taskAgent(available, id)!);
  return <AgentSelect task agents={agents} label={label} value={value}
    automatic={defaultId ? taskAgent(available, defaultId) : undefined}
    placeholder={placeholder || (available.size ? '重新选择 Agent' : '暂无可用 Agent')}
    disabled={busy || !available.size} unavailable={unavailable} onChange={change}/>;
}

export function plannedRecipient(value: string, defaultId: string) {
  if (value === AUTO_AGENT) return { agentId: defaultId, automatic: true as const };
  return { agentId: value || undefined };
}

export function PlannedOwnerPicker({ available, defaultId, value, change, busy, label = '任务负责人' }: {
  available: TaskRoster;
  defaultId: string;
  value: string;
  change: (value: string) => void;
  busy: boolean;
  label?: string;
}) {
  const personal = value === '';
  return <span className="qd-planned-owner">
    <TaskAgentPicker available={available} defaultId={defaultId} label={label} value={value} change={change}
      busy={busy} placeholder={personal ? '我跟进' : undefined}/>
    <button type="button" className="qd-btn ghost small" disabled={busy || (personal && !defaultId)}
      aria-label={label + ' · 我跟进'} aria-pressed={personal} onClick={() => change(personal ? AUTO_AGENT : '')}>我</button>
  </span>;
}
