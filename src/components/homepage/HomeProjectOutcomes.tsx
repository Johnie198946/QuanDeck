import {useMemo} from 'react';
import {usePreferences} from '../../state/preferences';
import {currentOutcomeText} from '../../../ui/workbench/projectGuideEdits';
import {analysisNoteId} from '../../data/projectAnalysisIdentity';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import type {Snapshot} from '../../data/types';
import {Icon} from '../ui/Icon';

export function HomeProjectOutcomes({projects,notes,onOpen,onCreate}:{
  projects:Snapshot[];notes:KnowledgeNote[];onOpen:(id:string)=>void;onCreate:()=>void;
}){
  const {preferences:{pinnedOutcomes}}=usePreferences();
  const recent=useMemo(()=>{
    const byId=new Map(notes.filter(note=>!note.archivedAt).map(note=>[note.id,note]));
    return projects.filter(s=>!s.project.deletedAt&&s.project.id).map(snapshot=>{
      const {project}=snapshot;
      const note=byId.get(analysisNoteId(project.id));
      const at=[project.createdAt??'',snapshot.collaboration?.events.at(-1)?.at??'',note?.updatedAt??''].sort().at(-1)!;
      const headline=currentOutcomeText(note)?.title;
      return {project,at,headline,pinned:!!pinnedOutcomes?.includes(project.id)};
    }).sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.at.localeCompare(a.at)).filter((r,index)=>r.pinned||index<4);
  },[projects,notes,pinnedOutcomes]);
  return <nav className="qh-project-notes" aria-label="最近项目成果笔记">
    <strong><Icon name="list-bullets" size={17}/>成果笔记</strong>
    <div>{recent.map(({project,headline,pinned})=><button type="button" key={project.id}
      aria-label={'打开成果笔记：'+project.name} title={[project.name,headline].filter(Boolean).join(' · ')}
      onClick={()=>onOpen(project.id)}>{pinned&&<Icon name="pin" size={13}/>}<span>{project.name}</span><Icon name="chevron-right" size={13}/></button>)}
      {!recent.length&&<span>把资料、进展和交付放进同一个项目</span>}</div>
    <button type="button" onClick={onCreate}><Icon name="plus" size={15}/>新建项目</button>
  </nav>;
}
