import './experience-selection.css';

export function ExperienceSaveIcon() {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
    <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.25 18.25V5.4a2.4 2.4 0 0 1 2.4-2.4H19.5v13.5H6.25a1.9 1.9 0 0 0 0 3.8H12m4.3 0h3.2v-3.8"/>
      <path d="M8 3.1v13.3"/>
    </g>
    <path d="M11.7 16.65h4.9v5.5l-2.45-1.45-2.45 1.45z" fill="currentColor"/>
  </svg>;
}

export function ExperienceSaveAction({onClick, disabled, className = ''}: {
  onClick: () => void; disabled?: boolean; className?: string;
}) {
  return <button type="button" className={'qd-exp-save ' + className} aria-label="记为经验" title="记为经验"
    disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={onClick}>
    <ExperienceSaveIcon/>
  </button>;
}
