import type { CSSProperties } from 'react';
import type { Snapshot } from '../../data/types';
import './project-cover.css';

export function ProjectCover({project}: {project:Snapshot['project']}) {
  const style = { '--cover': project.color || 'var(--qd-blue)' } as CSSProperties;
  return <span aria-hidden="true" className="qm-project-cover" style={style}><i/><b/></span>;
}
