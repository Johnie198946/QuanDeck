import type { ReactNode } from 'react';
import { BackButton, type BackAction } from '../../src/components/ui/BackButton';
import { Icon, type IconName } from '../../src/components/ui/Icon';
import './directory-title.css';

export function DirectoryTitle({ icon, children, id, tabIndex }: {
  icon: IconName; children: string; id?: string; tabIndex?: number;
}) {
  return <h1 className="qr-directory-title" id={id} tabIndex={tabIndex}>
    <Icon name={icon}/><span>{children}</span>
  </h1>;
}

export function DirectoryHeader({title,icon,id,children,center,back}:{title:string;icon:IconName;id?:string;children:ReactNode;center?:ReactNode;back?:BackAction}) {
  const heading = <DirectoryTitle icon={icon} id={id} tabIndex={-1}>{title}</DirectoryTitle>;
  return <header className="qd-directory-toolbar qd-directory-header qd-centered-header">
    {back ? <div className="qd-directory-start"><BackButton {...back}/>{heading}</div> : heading}
    {center && <div className="qd-header-center">{center}</div>}
    <div className="qd-directory-actions qd-header-end">{children}</div>
  </header>;
}
