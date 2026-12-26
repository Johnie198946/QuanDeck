import { QuanDeckMark } from '../brand/QuanDeckLogo';
import { LoadingDots } from './LoadingDots';
import './loading-state.css';

type LoadingProps = {
  children: string;
  size?: 'page' | 'panel' | 'inline';
};

/** Use only while the surface has no data to display. Preserve readable
 * content during refresh and leave task / Agent progress to its own source. */
export function LoadingState({ children, size = 'panel' }: LoadingProps) {
  return <span className="qd-load-state" data-size={size} role="status">
    {size === 'inline' ? <LoadingDots/> :
      <span className="qd-load-orbit" aria-hidden="true"><QuanDeckMark size={18}/></span>}
    <span>{children}</span>
  </span>;
}
