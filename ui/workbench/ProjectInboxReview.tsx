import { useMemo } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { ProjectCover } from '../../src/components/projects/ProjectOverview';
import { DeleteProjectButton } from '../../src/components/projects/ProjectLifecycle';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import type { Snapshot } from '../../src/data/types';
import { analysisNoteId } from './projectAnalysisNotes';
import { directorySummary } from './projectDirectorySummary';
import { ProjectCoverPicker } from './ProjectCoverPicker';
import { DirectoryTitle } from './DirectoryTitle';
import './project-inbox-review.css';

export function ProjectBackButton({ onClick, label="返回项目列表" }: { onClick: () => void;label?:string }) {
  return <button className="qr-project-back" type="button" title={label} aria-label={label} onClick={onClick}>
    <Icon name="chevron-left" size={18}/>
  </button>;
}

export function ProjectInboxIndex({ projects, onOpen, onCreate }: {
  projects: Snapshot[];
  onOpen: (id: string) => void; onCreate: (color?: string) => void;
}) {
  const { library, ready, error } = useKnowledgeLibrary();
  const rows = useMemo(() => {
    const notes = new Map(library.notes.map(note => [note.id, note]));
    return projects.map(snapshot => {
      const { project } = snapshot;
      return { project, summary: directorySummary(snapshot, notes.get(analysisNoteId(project.id))) };
    });
  }, [projects, library.notes]);
  return <>
    <header className="qr-inbox-header">
      <DirectoryTitle icon="check-square">项目</DirectoryTitle>
      {rows.length > 0 && <ProjectCoverPicker onChoose={onCreate}/>}
    </header>
    <section className="qr-inbox-directory" aria-label="项目目录">
      {rows.length > 0 && <div className="qr-inbox-subhead"><h2>全部项目 <span>{rows.length}</span></h2></div>}
      {rows.length ? <table className="qr-project-table" aria-label="快速进入项目">
        <thead><tr><th scope="col">项目名称</th><th scope="col">项目概述</th><th scope="col" className="qr-project-actions">操作</th></tr></thead>
        <tbody>{rows.map(({ project, summary }) => <tr key={project.id}>
          <th scope="row">
            <button type="button" className="qr-project-open"
              data-project-id={project.id} aria-label={'打开项目：'+project.name} onClick={() => onOpen(project.id)}>
              <ProjectCover project={project}/><span className="qr-project-name" title={project.name}>{project.name}</span>
            </button>
          </th>
          <td className="qr-project-overview">
            {summary.text
              ? <p title={summary.text}>{summary.text}</p>
              : <span className="qr-project-no-overview">{!ready ? '…' : error ? '项目分析暂时无法读取' : summary.pending ? '等待分析完成' : '暂无项目概述'}</span>}
          </td>
          <td className="qr-project-actions">
            <DeleteProjectButton projectId={project.id} title={project.name} className="qr-project-delete"/>
          </td>
        </tr>)}</tbody>
      </table> : <div className="qr-project-start">
        <span className="qr-project-start-icon" aria-hidden="true"><Icon name="folder" size={24}/></span>
        <h2>创建第一个项目</h2>
        <p>在项目里整理目标、跟进任务和查看成果。</p>
        <ProjectCoverPicker onChoose={onCreate}/>
      </div>}
    </section>
  </>;
}
