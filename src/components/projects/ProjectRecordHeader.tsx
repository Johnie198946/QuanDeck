import type { ReactNode } from 'react';
import { BackButton } from '../ui/BackButton';
import './project-records.css';

export function ProjectRecordHeader({title, project, back, backLabel, children}: {
  title:string;
  project:string;
  back:()=>void;
  backLabel:string;
  children:ReactNode;
}) {
  return <header className="qd-record-header qd-detail-titlebar">
    <BackButton label={backLabel} onClick={back}/>
    <h1 title={title}>{title}</h1>
    <span title={project}>{project}</span>
    <div className="qd-record-actions">{children}</div>
  </header>;
}
