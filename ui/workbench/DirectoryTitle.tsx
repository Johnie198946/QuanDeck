import { Icon, type IconName } from '../../src/components/ui/Icon';
import './directory-title.css';

export function DirectoryTitle({ icon, children, id, tabIndex }: {
  icon: IconName; children: string; id?: string; tabIndex?: number;
}) {
  return <h1 className="qr-directory-title" id={id} tabIndex={tabIndex}>
    <Icon name={icon}/><span>{children}</span>
  </h1>;
}
