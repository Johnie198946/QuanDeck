import type { ReactNode } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { useDockMotion } from './useDockMotion';
import './drawer-review.css';

export function ReviewRail({navigation, previousAction}: {
  navigation: ReactNode;
  previousAction?: { label: string; onClick: () => void };
}) {
  const rail = useDockMotion();
  return <div ref={rail} className="qr-library-rail">{navigation}
    {previousAction && <button type="button" className="qr-project-origin-back" onClick={previousAction.onClick}
      data-dock="end" data-qd-press="off" title={previousAction.label} aria-label={previousAction.label}>
      <Icon name="chevron-left" size={16}/><span>{previousAction.label==='返回项目管理'?'返回项目':previousAction.label}</span>
    </button>}
  </div>;
}
