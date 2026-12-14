import type { CSSProperties } from 'react';
import { AgentLogo, agentLogoInitial, agentLogoSource, type AgentLogoIdentity } from './AgentLogo';
import './agent-select.css';

export function AgentSelect({ agents, label, value, placeholder, disabled, onChange }: {
  agents: readonly AgentLogoIdentity[];
  label: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const selected = agents.find(agent => agent.id === value);

  return <span className={`qd-agent-select${selected ? ' has-agent' : ''}`}>
    {selected && <span className="qd-agent-select-mark"><AgentLogo agent={selected} size={20} /></span>}
    <select
      className="qd-agent-select-control"
      aria-label={label}
      value={selected?.id ?? ''}
      disabled={disabled}
      onChange={event => onChange(event.currentTarget.value)}
    >
      {placeholder && <option value="" disabled>{placeholder}</option>}
      {agents.map(agent => {
        const source = agentLogoSource(agent);
        const style = source
          ? { '--agent-option-image': `url(${JSON.stringify(source)})` }
          : { '--agent-option-color': agent.color };
        return <option
          key={agent.id}
          value={agent.id}
          data-initial={source ? undefined : agentLogoInitial(agent)}
          data-custom={agent.logo ? 'true' : undefined}
          style={style as CSSProperties}
        >{agent.name}</option>;
      })}
    </select>
  </span>;
}
