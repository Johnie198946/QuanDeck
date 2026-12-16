import {subprojectOverview} from '../../src/data/projections/subprojects';
import './subprojects.css';
import { useMemo, useState } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { ProjectCover } from '../../src/components/projects/ProjectOverview';
import { DeleteProjectButton } from '../../src/components/projects/ProjectLifecycle';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { ProjectGuideCoverDialog } from './ProjectGuideCoverDialog';
import type { GuideCoverSettings } from '../../src/data/knowledgeNotes';
import {useNoteCover} from './coverStore';
import {businessTasks} from '../../src/data/businessTasks';
import type {ProductAttention} from '../../src/data/productAttention';
import type { Snapshot } from '../../src/data/types';
import { analysisNoteId } from './projectAnalysisNotes';
import { directorySummary } from './projectDirectorySummary';

import { DirectoryCard } from './DirectoryCard';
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

function DirectoryCoverEditor({project,coverId,settings,disabled}:{
  project:Snapshot['project'];coverId?:string;settings?:GuideCoverSettings;disabled:boolean;
}) {
  const coverUrl=useNoteCover(coverId);
  const [editing,setEditing]=useState(false);
  return <>
    <button className="qdir-edit-cover" type="button" aria-label={'更换封面：'+project.name}
      aria-haspopup="dialog" disabled={disabled} onClick={()=>setEditing(true)}>
      <span><Icon name="picture" size={15}/>更换封面</span>
    </button>
    {editing && <ProjectGuideCoverDialog project={project} coverId={coverId} coverUrl={coverUrl} settings={settings} onClose={()=>setEditing(false)}/>}
  </>;
}

export function ProjectInboxIndex({ projects, reminders, onOpen, onCreate }: {
  projects: Snapshot[]; reminders:ProductAttention[];
  onOpen: (id: string,groupId?:string) => void; onCreate: (color?: string) => void;
}) {
  const { library, ready, error } = useKnowledgeLibrary();
  const rows = useMemo(() => {
    const notes = new Map(library.notes.filter(note=>!note.archivedAt).map(note => [note.id, note]));
    return projects.map(snapshot => {
      const { project } = snapshot;
      const note=notes.get(analysisNoteId(project.id));
      const alerts=reminders.filter(r=>r.projectId===project.id);
      return {project,groups:snapshot.projectPlanning?.subprojects?.length?subprojectOverview(snapshot).groups:[],coverId:note?.coverId,settings:note?.projectGuideCover,summary:directorySummary(snapshot,note),alerts,taskCount:businessTasks(snapshot).length};
    });
  }, [projects, reminders, library.notes]);
  return <>
    <DirectoryHeader title="项目空间" icon="check-square"><button type="button" className="qr-primary-action qr-inbox-create" aria-label="创建项目" onClick={()=>onCreate()}><Icon name="plus" size={14}/>新建项目</button></DirectoryHeader>
    <section className="qr-inbox-directory qspace-directory" aria-label="项目空间目录">
      {rows.length ? <>
        <ul className="qr-project-table qdir-cards" aria-label="项目空间列表">
          {rows.map(({project,summary,coverId,settings,alerts,taskCount,groups})=><li key={project.id}>
            <DirectoryCard className="qr-project-open" data-project-id={project.id} aria-label={'打开项目：'+project.name}
              heading={project.name} picture={<DirectoryCover coverId={coverId} project={project}/>} onClick={()=>onOpen(project.id)}
              summary={summary.text || (!ready ? '…' : error ? '项目分析暂时无法读取' : summary.pending ? '等待分析完成' : '暂无项目概述')}
              metadata={<><span>{taskCount} 项任务</span>{groups.length>0 && <span>{groups.length} 个子项目</span>}{alerts.length>0 && <span className="qdir-alert">等我处理 <span className="qspace-count">{alerts.length}</span></span>}</>}
            />
            {groups.length>0 && <div className="qsub-directory" aria-label={project.name+'的子项目'}>
              {groups.map(group=><button type="button" key={group.id} onClick={()=>onOpen(project.id,group.id)}
                  aria-label={'打开子项目 '+group.name+'，已完成 '+group.done+' / '+group.total+' 项任务'}>
                <Icon name={group.done>0&&group.done===group.total?'check':'folder'} size={14}/>
                <strong>{group.name}</strong><span>{group.done} / {group.total}</span><Icon name="chevron-right" size={13}/>
              </button>)}
            </div>}
            <DirectoryCoverEditor project={project} coverId={coverId} settings={settings} disabled={!ready}/>
            <div className="qdir-actions">
              <DeleteProjectButton projectId={project.id} title={project.name}/>
            </div>
          </li>)}
        </ul>
      </> : <div className="qr-project-start"><span className="qr-project-start-icon"><Icon name="folder" size={24}/></span><h2>创建第一个项目空间</h2><p>在这里整理资料、安排任务和阅读成果。</p></div>}
    </section>
  </>;
}
