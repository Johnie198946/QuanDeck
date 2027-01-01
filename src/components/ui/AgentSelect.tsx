import type { CSSProperties } from 'react';
import { preload } from 'react-dom';
import { AgentLogo, agentLogoInitial, agentLogoSource, type AgentLogoIdentity } from './AgentLogo';
import './agent-select.css';

export const AUTO_AGENT = '@auto';

export function AgentSelect({ agents, label, value, placeholder, disabled, onChange, automatic, task, unavailable, className, hint }: {
  agents: readonly AgentLogoIdentity[];
  label: string;
  className?: string;
  hint?: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  automatic?: AgentLogoIdentity;
  task?: boolean;
  unavailable?: (id: string) => boolean;
}) {
  // The automatic row borrows the current default's identity, never its value.
  // In particular, explicitly selecting the very same Agent means single dispatch.
  const rows = agents.map(agent => ({ agent, key: agent.id, text: agent.name }));
  if (automatic) rows.unshift({ agent: automatic, key: AUTO_AGENT, text: 'auto' });
  const selected = rows.find(row => row.key === value);
  const title = selected?.key === AUTO_AGENT ? '自动派发（默认） · ' + selected.agent.name : selected?.text ?? placeholder;
  const empty = <option value="" disabled hidden={task}>{placeholder}</option>;

  return <span className={`qd-agent-select${selected ? ' has-agent' : ''}${task ? ' qd-task-agent' : ''}`}>
    {selected && <span className="qd-agent-select-mark" key={task ? JSON.stringify([selected.key, selected.agent.id]) : undefined}><AgentLogo agent={selected.agent} size={task ? 18 : 20} /></span>}
    <select
      className={'qd-agent-select-control' + (className ? ' ' + className : '')}
      aria-label={label}
      title={hint ? [title, hint].filter(Boolean).join(' · ') : task ? title : undefined}
      value={selected?.key ?? ''}
      disabled={disabled}
      onKeyDown={event => {
        // The first Escape belongs to the native picker, not the surrounding form.
        if (task && event.key === 'Escape' && event.currentTarget.matches(':open')) event.stopPropagation();
      }}
      onChange={event => onChange(event.currentTarget.value)}
    >
      {!task && placeholder && empty}
      {rows.map(({ agent, key, text }) => {
        const source = agentLogoSource(agent);
        // Native pickers load option backgrounds only on open. Warm the bundled
        // images while the trigger is visible, without fetching custom URLs.
        if (task && source && !agent.logo) preload(source, { as: 'image' });
        const style = source
          ? { '--agent-option-image': `url(${JSON.stringify(source)})` }
          : { '--agent-option-color': agent.color };
        return <option
          key={key}
          value={key}
          disabled={unavailable?.(key)}
          data-initial={source ? undefined : agentLogoInitial(agent)}
          data-custom={agent.logo ? 'true' : undefined}
          style={style as CSSProperties}
        >{text}</option>;
      })}
      {task && !selected && empty}
    </select>
    {task && selected && <span className="qd-agent-caption" aria-hidden="true">{selected.text}</span>}
  </span>;
}
