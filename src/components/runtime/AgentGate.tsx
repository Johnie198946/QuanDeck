import {AgentLogo} from '../ui/AgentLogo';
import './agent-gate.css';

// A visual cue for inspecting a request. Only the provider can settle it.
export function AgentGate({tool,source}:{tool:string;source:string}) {
  return <span className="qd-agent-gate" aria-hidden="true">
    <svg viewBox="0 0 44 40" fill="none">
      <path d="M3 10Q3 6 7 6h10l5 5h14q4 0 4 4v15q0 5-5 5H8q-5 0-5-5Z" fill="currentColor"/>
      <g className="qd-gate-paper">
        <rect x="8" y="11" width="26" height="19" rx="3" fill="var(--qr-cream)" transform="rotate(-6 21 20)"/>
        <rect x="10" y="10" width="25" height="21" rx="3" fill="var(--qr-surface)" stroke="var(--qr-hairline)"/>
        <path d="M14 14h11m-11 3h15" stroke="currentColor" strokeLinecap="round" opacity=".5"/>
      </g>
      <path className="qd-gate-cover" d="M2 21q0-3 3.5-3H17l4-3h17q4 0 4 4l-2 12q-.5 4-5 4H8q-4.5 0-5-4Z"/>
    </svg>
    {tool && <span><AgentLogo agent={{id:tool,name:source,color:'var(--qr-muted)'}} size={16}/></span>}
  </span>;
}
