import { Icon } from './Icon';
import './back-button.css';

export type BackAction = { label: string; onClick: () => void };

export function BackButton({label, onClick}: BackAction) {
  return <button type="button" className="qd-back-button" title={label} aria-label={label} onClick={onClick}>
    <Icon name="chevron-left" size={17}/>
  </button>;
}
