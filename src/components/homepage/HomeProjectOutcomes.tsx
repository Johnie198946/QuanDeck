import { HomeCardButton } from './HomeCardButton';
import type {BoardCard} from '../../data/projections/homeBoardData';
import {useMemo} from 'react';
import {usePreferences} from '../../state/preferences';
import {projectWriting} from '../../data/projections/projectWriting';
import {currentOutcomeText} from '../../../ui/workbench/projectGuideEdits';
import {analysisNoteId} from '../../data/projectAnalysisIdentity';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import type {Snapshot} from '../../data/types';
import {Icon} from '../ui/Icon';

export function HomeProjectOutcomes({projects,notes,cards,all,onOpen,onOpenNote,onCreate}:{
  cards:BoardCard[];onOpenNote:(id:string)=>void;all:()=>void;
  projects:Snapshot[];notes:KnowledgeNote[];onOpen:(id:string)=>void;onCreate:()=>void;
}){
  const {preferences:{pinnedOutcomes}}=usePreferences();
  const recent=useMemo(()=>{
    const byId=new Map(notes.filter(note=>!note.archivedAt).map(note=>[note.id,note]));
    return projects.filter(s=>!s.project.deletedAt&&s.project.id).map(snapshot=>{
      const {project}=snapshot;
      const note=byId.get(analysisNoteId(project.id));
      const docs=projectWriting(snapshot,notes);
      const latest=docs[0];
      const at=[latest?.at||'',project.createdAt??'',snapshot.collaboration?.events.at(-1)?.at??'',note?.updatedAt??''].sort().at(-1)!;
      const incoming=!note&&docs.length===1&&latest;
      const headline=docs.length>1?docs.length+' 份项目文档':incoming?incoming.title:currentOutcomeText(note)?.title;
      return {project,at,headline,documents:docs.length,entry:incoming&&incoming.id,pinned:!!pinnedOutcomes?.includes(project.id)};
    }).sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.at.localeCompare(a.at)).filter((r,index)=>r.pinned||index<4);
  },[projects,notes,pinnedOutcomes]);
  return <section className="qh-project-notes qh-panel" aria-label="最近项目成果笔记">
    <header><h2><Icon name="folder" size={19}/>我的项目</h2>
      <button type="button" onClick={all}>全部项目 <Icon name="chevron-right" size={15}/></button></header>
    <div>{recent.map(({project,headline,pinned,entry,documents})=>{
      const items=cards.filter(c=>c.projectId===project.id);
      const n=items.filter(c=>c.state==='done').length;
      return <HomeCardButton type="button" key={project.id} deletion={{kind:'project',projectId:project.id,title:project.name}}
        aria-label={'打开成果笔记：'+project.name} title={[project.name,headline].filter(Boolean).join(' · ')} onClick={()=>entry?onOpenNote(entry):onOpen(project.id)}>
        <i aria-hidden="true" className="qh-project-art qr-still-life"/>
        <strong>{pinned&&<Icon name="pin" size={13}/>}{project.name}</strong>
        <span>{documents?documents+' 份文档'+(items.length?' · ':''):''}{items.length?n+' / '+items.length+' 项完成':!documents?'暂无任务':''}</span>{!!items.length&&<progress max={items.length||1} value={n}/>}
      </HomeCardButton>;
    })}
    <button className="qh-create-project" type="button" onClick={onCreate}><Icon name="plus" size={17}/>新建项目</button></div>
  </section>;
}
