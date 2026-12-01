import { useId, useMemo, useState, type ReactNode } from 'react';
import type { Snapshot } from '../../src/data/types';
import { HomeProjectGantt } from '../../src/components/homepage/HomeProjectGantt';
import { homeBoardCards } from '../../src/components/homepage/homeBoardData';
import type { BoardProps } from '../../src/components/homepage/HomeBoard';
import { legacyNoteSources } from '../../src/data/noteTaskSource';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { Icon } from '../../src/components/ui/Icon';
import './project-views.css';

type Navigation = Pick<BoardProps,'onOpenBoardTask'|'onOpenProject'|'onOpenSchedule'|'onOpenNote'|'onOpenMonitor'|'onCreateTask'>;
type Props = Navigation & { snapshot:Snapshot; children:ReactNode };

export function ProjectTimelineReview({snapshot,children,...navigation}:Props) {
  const [editing,setEditing] = useState(false);
  const editorId = useId();
  const {library}=useKnowledgeLibrary();
  const notes=library.notes;
  const projects = useMemo(()=>[snapshot],[snapshot]);
  const sources=useMemo(()=>legacyNoteSources(projects,notes),[projects,notes]);
  const cards = useMemo(()=>homeBoardCards(projects,notes,sources,Date.now())
    .filter(card=>card.projectId===snapshot.project.id),[projects,notes,sources,snapshot.project.id]);
  return <section className="qr-project-timeline qh-panel-projects" aria-label="项目甘特图">
    <div className="qr-project-timeline-tools"><button type="button" className="qp-btn" aria-controls={editorId}
      aria-pressed={editing} onClick={()=>setEditing(!editing)}><Icon size={14} name={editing?'calendar':'pencil'}/>
      {editing?'返回时间轴':'调整排期'}</button></div>
    <div hidden={editing}><HomeProjectGantt projects={projects} notes={notes} cards={cards} legacyNoteSources={sources} {...navigation}/></div>
    <div hidden={!editing} id={editorId}>{children}</div>
  </section>;
}
