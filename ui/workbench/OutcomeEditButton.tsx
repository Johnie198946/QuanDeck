import type { ButtonHTMLAttributes } from 'react';
import './outcome-edit-button.css';

export function OutcomeEditIcon() {
  return <svg className="qr-outcome-edit-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M8 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/>
    <rect x="8" y="2" width="8" height="5" rx="1.6"/><path d="m8.3 13.6 2.5 2.4 5-5"/>
  </svg>;
}

export function OutcomeEditButton({ children, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  if (document.documentElement.dataset.workbench !== 'desktop') return <button {...props} className={className}>{children}</button>;
  return <button {...props} aria-haspopup="dialog" className={['qr-outcome-edit',className].filter(Boolean).join(' ')}>
    <OutcomeEditIcon/>{children}
  </button>;
}
