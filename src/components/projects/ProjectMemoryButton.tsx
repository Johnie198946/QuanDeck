import { useState } from 'react';
import type { Snapshot } from '../../data/types';
import { Icon } from '../ui/Icon';
import { deferredDialog } from '../layout/PageRenderBoundary';

const ProjectMemoryDialog = deferredDialog('项目记忆', () => import('./ProjectMemoryDialog').then(m => m.ProjectMemoryDialog));

export function ProjectMemoryButton({snapshot,taskId,label='项目记忆'}:{snapshot:Snapshot;taskId?:string;label?:string}){
  const [open,setOpen]=useState(false);
  return <><button type="button" className="qd-link" onClick={()=>setOpen(true)}>
    <Icon name="bookmark" size={15}/>{label}</button>
    {open && <ProjectMemoryDialog key={snapshot.project.id} snapshot={snapshot} taskId={taskId} onClose={()=>setOpen(false)}/>}</>;
}
