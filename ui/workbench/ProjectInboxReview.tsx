import { useMemo, useState } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { ProjectCover } from '../../src/components/projects/ProjectOverview';
import { DeleteProjectButton } from '../../src/components/projects/ProjectLifecycle';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import {useNoteCover} from './coverStore';
import {businessTasks} from '../../src/data/businessTasks';
import type {ProductAttention} from '../../src/data/productAttention';
import type { Snapshot } from '../../src/data/types';
import { analysisNoteId } from './projectAnalysisNotes';
import { directorySummary } from './projectDirectorySummary';

import { DirectoryHeader } from './DirectoryTitle';
import './project-inbox-review.css';

export function ProjectBackButton({ onClick, label="返回项目列表" }: { onClick: () => void;label?:string }) {
  return <button className="qr-project-back" type="button" title={label} aria-label={label} onClick={onClick}>
    <Icon name="chevron-left" size={18}/>
  </button>;
}

function DirectoryCover({coverId,project}:{coverId?:string;project:Snapshot['project']}) {
  const src=useNoteCover(coverId);
  return src ? <img alt="" className="qdir-cover" src={src}/> : <ProjectCover project={project}/>;
}

const pinKey='quandeck.project-space.pins.v1';
function readPins():string[] {
  try {const ids:unknown=JSON.parse(localStorage.getItem(pinKey) || '[]');return Array.isArray(ids)?ids.filter((id):id is string=>typeof id==='string'):[];}
  catch{return [];}
}

export function ProjectInboxIndex({ projects, reminders, onOpen, onCreate }: {
  projects: Snapshot[]; reminders:ProductAttention[];
  onOpen: (id: string) => void; onCreate: (color?: string) => void;
}) {
  const { library, ready, error } = useKnowledgeLibrary();
  const [pins,setPins]=useState(readPins);
  const [pinError,setPinError]=useState('');
  function togglePin(id:string){
    const current=readPins();
    const next=current.includes(id)?current.filter(key=>key!==id):[id,...current];
    try{localStorage.setItem(pinKey,JSON.stringify(next));setPins(next);setPinError('');}
    catch{setPinError('固定设置未能保存，请重试。');}
  }
  const rows = useMemo(() => {
    const notes = new Map(library.notes.filter(note=>!note.archivedAt).map(note => [note.id, note]));
    return projects.map(snapshot => {
      const { project } = snapshot;
      const note=notes.get(analysisNoteId(project.id));
      const alerts=reminders.filter(r=>r.projectId===project.id);
      return {project,coverId:note?.coverId,summary:directorySummary(snapshot,note),alerts,taskCount:businessTasks(snapshot).length};
    });
  }, [projects, reminders, library.notes]);
  const visible=rows.slice().sort((a,b)=>Number(pins.includes(b.project.id))-Number(pins.includes(a.project.id)));
  return <>
    <DirectoryHeader title="项目空间" icon="check-square"><button type="button" className="qr-primary-action qr-inbox-create" aria-label="创建项目" onClick={()=>onCreate()}><Icon name="plus" size={14}/>新建项目</button></DirectoryHeader>
    <section className="qr-inbox-directory qspace-directory" aria-label="项目空间目录">
      {rows.length ? <>
        {pinError && <p role="alert">{pinError}</p>}
        <ul className="qr-project-table qdir-cards" aria-label="项目空间列表">
          {visible.map(({project,summary,coverId,alerts,taskCount})=><li key={project.id}>
            <button type="button" className="qr-project-open qdir-open qd-directory-card" data-project-id={project.id} aria-label={'打开项目：'+project.name} onClick={()=>onOpen(project.id)}>
              <span className="qdir-picture"><DirectoryCover coverId={coverId} project={project}/></span>
              <strong className="qr-project-name">{project.name}</strong>
              <span className="qdir-summary">{summary.text || project.description || (!ready ? '…' : error ? '项目分析暂时无法读取' : summary.pending ? '等待分析完成' : '暂无项目概述')}</span>
              <span className="qdir-meta"><span>{taskCount} 项任务</span>{alerts.length>0 && <span className="qdir-alert">等我处理 <span className="qspace-count">{alerts.length}</span></span>}</span>
            </button>
            <div className="qdir-actions"><button type="button" aria-pressed={pins.includes(project.id)} aria-label={(pins.includes(project.id)?'取消固定':'固定')+project.name} title="固定空间" onClick={()=>togglePin(project.id)}><Icon name="pin" size={14}/></button>
              <DeleteProjectButton projectId={project.id} title={project.name}/>
            </div>
          </li>)}
        </ul>
      </> : <div className="qr-project-start"><span className="qr-project-start-icon"><Icon name="folder" size={24}/></span><h2>创建第一个项目空间</h2><p>在这里整理资料、安排任务和阅读成果。</p></div>}
    </section>
  </>;
}
