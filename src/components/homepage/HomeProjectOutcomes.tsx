import type {BoardCard} from '../../data/projections/homeBoardData';
import {useMemo} from 'react';
import {usePreferences} from '../../state/preferences';
import {currentOutcomeText} from '../../../ui/workbench/projectGuideEdits';
import {analysisNoteId} from '../../data/projectAnalysisIdentity';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import type {Snapshot} from '../../data/types';
import {Icon} from '../ui/Icon';

export function HomeProjectOutcomes({projects,notes,cards,all,onOpen,onCreate}:{
  cards:BoardCard[];all:()=>void;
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
  return <section className="qh-project-notes qh-panel" aria-label="最近项目成果笔记">
    <header><h2><Icon name="folder" size={18}/>我的项目</h2>
      <button type="button" onClick={all}>全部项目 <Icon name="chevron-right" size={14}/></button></header>
    <div>{recent.map(({project,headline,pinned})=>{
      const items=cards.filter(c=>c.projectId===project.id);
      const n=items.filter(c=>c.state==='done').length;
      return <button type="button" key={project.id}
        aria-label={'打开成果笔记：'+project.name} title={[project.name,headline].filter(Boolean).join(' · ')} onClick={()=>onOpen(project.id)}>
        <i aria-hidden="true" className="qh-project-art qr-still-life"/>
        <strong>{pinned&&<Icon name="pin" size={13}/>}{project.name}</strong>
        <span>{items.length?n+' / '+items.length+' 项完成':'暂无任务'}</span><progress max={items.length||1} value={n}/>
      </button>;
    })}
    <button className="qh-create-project" type="button" onClick={onCreate}><Icon name="plus" size={17}/>新建项目</button></div>
  </section>;
}
