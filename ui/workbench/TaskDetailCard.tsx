import { useId, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { Icon, type IconName } from '../../src/components/ui/Icon';
import './task-detail-card.css';

type Props=Omit<ComponentPropsWithoutRef<'section'>,'children'> & {
  label:string;
  icon:IconName;
  action?:ReactNode;
  children:ReactNode;
};

export function TaskDetailCard({label,icon,action,className='',children,...rest}:Props){
  const heading=useId();
  return <section {...rest} role="region" aria-labelledby={heading} className={'qat-info-card qdc-card '+className}>
    <header className="qdc-header"><h3 id={heading}><Icon name={icon} size={14}/><span>{label}</span></h3>{action}</header>
    {children}
  </section>;
}
