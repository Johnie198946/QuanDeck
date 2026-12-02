import { guideTitleFont } from './guideTitleFont';
import { useId, useMemo, useRef, useState } from 'react';
import type { Snapshot } from '../../src/data/types';
import { ProjectCover } from '../../src/components/projects/ProjectOverview';
import { Icon } from '../../src/components/ui/Icon';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { useNoteCover } from './coverStore';
import { analysisNoteId } from './projectAnalysisNotes';
import { projectGuideData } from './projectSpaceGuideData';
import { chapterView } from './projectGuideEdits';
import { getProjectSpaceCollection } from './projectSpaceCollectionData';
import { ProjectGuideCoverDialog } from './ProjectGuideCoverDialog';
import { ProjectGuideChapter } from './ProjectGuideChapter';
import './project-space-guide.css';

export { projectGuideSummary } from './projectSpaceGuideData';

interface Props {snapshot:Snapshot;onOpenWorkflow:(taskId:string,itemId?:string)=>void;onOpenMaterial?:(id:string)=>void}

export function ProjectSpaceGuide(props:Props) {return <Guide key={props.snapshot.project.id} {...props}/>;}

function Guide({snapshot,onOpenWorkflow,onOpenMaterial}:Props) {
  const [versionId,setVersionId]=useState<string>(),[choosing,setChoosing]=useState(false);
  const coverButton=useRef<HTMLButtonElement>(null);
  const {publications,version,chapters}=useMemo(()=>projectGuideData(snapshot,versionId),[snapshot,versionId]);
  const {library,ready,error}=useKnowledgeLibrary();
  const ownerId=analysisNoteId(snapshot.project.id);
  const note=library.notes.find(row=>row.id===ownerId&&!row.archivedAt);
  const cover=useNoteCover(note?.coverId??'mist-2');
  const materials=useMemo(()=>new Map(getProjectSpaceCollection(library,snapshot.project.id,snapshot).map(item=>[item.id,item])),[library,snapshot]);
  const id=useId();
  const date=version?.at??chapters.reduce((latest,chapter)=>chapter.at>latest?chapter.at:latest,'');
  const coverDate=date && Number.isFinite(Date.parse(date))?new Date(date).toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',timeZone:snapshot.project.timeZone}):'';
  return <div className="qsg-reader">
    <header className="qsg-cover"><div className="qsg-cover-text">
      <div className="qsg-cover-meta"><span>{version?'已发布成果':'项目成果笔记'}</span>{version && <span>v{version.version}</span>}</div>
      <h2 className={guideTitleFont(version?.title||snapshot.project.name)}>{version?.title||snapshot.project.name}</h2>
      {snapshot.project.description && <p>{snapshot.project.description}</p>}
      {chapters.length>0 && <div className="qsg-edition"><span><Icon name="list-bullets" size={12}/>{chapters.length} 个章节</span>{coverDate && <time dateTime={date}>{coverDate}</time>}</div>}
    </div><div className="qsg-cover-figure">
      {cover?<img className="qsg-cover-picture" src={cover} alt=""/>:<ProjectCover project={snapshot.project}/>}
      <button type="button" ref={coverButton} aria-label="编辑封面" title="编辑封面" disabled={!ready} aria-haspopup="dialog" onClick={()=>setChoosing(true)}><Icon name="pencil" size={13}/><span>编辑封面</span></button>
    </div></header>
    {choosing && <ProjectGuideCoverDialog project={snapshot.project} coverId={note?.coverId} settings={note?.projectGuideCover} coverUrl={cover} onClose={()=>{
      setChoosing(false);coverButton.current?.focus({preventScroll:true});
    }}/>}
    {error && <p role="alert">{error}</p>}
    {publications.length>1 && <label className="qsg-select">已发布报告
      <select className="qd-select" value={version?.id} onChange={e=>setVersionId(e.target.value)}>{publications.map(row=><option value={row.id} key={row.id}>{row.title} · v{row.version}</option>)}</select></label>}
    {chapters.length>0?<div className="qsg-layout" key={version?.id??'accepted'}>
      <nav className="qsg-toc" aria-label="成果目录"><h3>目录</h3><ol>{chapters.map((chapter,index)=>{
        const entry=chapterView(note,version?.id,chapter);
        return <li key={chapter.id}><Icon name="pin" size={13} className="qsg-stop"/><button type="button" onClick={()=>{
          const heading=document.getElementById(id+'-chapter-'+index);heading?.focus({preventScroll:true});heading?.scrollIntoView({block:'start'});
        }}>{entry.displayFigure?.url && <img src={entry.displayFigure.url} alt="" loading="lazy"/>}<span>{entry.title}</span></button></li>;
      })}</ol></nav>
      <div className="qsg-pages">{chapters.map((chapter,index)=><ProjectGuideChapter key={chapter.id} headingId={id+'-chapter-'+index} index={index}
        snapshot={snapshot} chapter={chapter} library={library} note={note} versionId={version?.id} materialById={materials} onOpenWorkflow={onOpenWorkflow} onOpenMaterial={onOpenMaterial}/>)}</div>
    </div>:<div className="qsg-empty"><Icon name="bookmark" size={23}/><div><h3>尚无已验收成果</h3><p>任务通过验收后，交付内容会在这里汇集成篇。</p></div></div>}
  </div>;
}
