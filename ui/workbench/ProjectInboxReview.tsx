import {usePreferences} from '../../src/state/preferences';
import {LoadingState} from '../../src/components/ui/LoadingState';
import {subprojectOverview} from '../../src/data/projections/subprojects';
import './subprojects.css';
import { useMemo, useState } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import {ProgressTrail} from './ProgressTrail';
import {useTaskBoardData} from '../../src/components/homepage/HomeProjects';
import { ArchivedProjectsDialog, DeleteProjectButton } from '../../src/components/projects/ProjectLifecycle';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { ProjectGuideCoverDialog } from './ProjectGuideCoverDialog';
import type { GuideCoverSettings } from '../../src/data/knowledgeNotes';
import {projectCoverId,useNoteCover} from './coverStore';
import type {ProductAttention} from '../../src/data/productAttention';
import type { Snapshot } from '../../src/data/types';
import { analysisNoteId } from './projectAnalysisNotes';
import {currentOutcomeText} from './projectGuideEdits';
import {readableNoteLines} from './libraryText';
import { directorySummary } from './projectDirectorySummary';

import { DirectoryCard } from './DirectoryCard';
import { DirectoryHeader } from './DirectoryTitle';
import './project-inbox-review.css';

export function ProjectBackButton({ onClick, label="返回项目列表" }: { onClick: () => void;label?:string }) {
  return <button className="qr-project-back" type="button" title={label} aria-label={label} onClick={onClick}>
    <Icon name="chevron-left" size={18}/>
  </button>;
}

function DirectoryCover({coverId,project,done,total}:{coverId?:string;project:Snapshot['project'];done:number;total:number}) {
  const src=useNoteCover(coverId);
  return src ? <img alt="" className="qdir-cover" src={src}/> : <ProgressTrail projectId={project.id} done={done} total={total}/>;
}

function DirectoryCoverEditor({project,coverId,settings,disabled}:{
  project:Snapshot['project'];coverId?:string;settings?:GuideCoverSettings;disabled:boolean;
}) {
  const coverUrl=useNoteCover(coverId??projectCoverId(project.id));
  const [editing,setEditing]=useState(false);
  return <>
    <button className="qdir-edit-cover" type="button" aria-label={'更换封面：'+project.name}
      aria-haspopup="dialog" title="更换封面" disabled={disabled} onClick={()=>setEditing(true)}>
      <span><Icon name="picture" size={15}/></span>
    </button>
    {editing && <ProjectGuideCoverDialog project={project} coverId={coverId} coverUrl={coverUrl} settings={settings} onClose={()=>setEditing(false)}/>}
  </>;
}

export function ProjectInboxIndex({ projects, reminders, onOpen, onCreate }: {
  projects: Snapshot[]; reminders:ProductAttention[];
  onOpen: (id: string,groupId?:string) => void; onCreate: (color?: string) => void;
}) {
  const { library, ready, error } = useKnowledgeLibrary();
  const {preferences,update}=usePreferences();
  const pins=preferences.pinnedOutcomes;
  const {cards}=useTaskBoardData(projects,library.notes);
  const [query,search]=useState(''),[attention,filter]=useState(false);
  const [archive,showArchive]=useState(false);
  const rows = useMemo(() => {
    const notes = new Map(library.notes.filter(note=>!note.archivedAt).map(note => [note.id, note]));
    const counts=new Map<string,{done:number;total:number}>();
    for(const card of cards){
      if(!card.projectId)continue;
      const tally=counts.get(card.projectId)??{done:0,total:0};
      tally.total++;
      if(card.state==='done')tally.done++;
      counts.set(card.projectId,tally);
    }
    return projects.map(snapshot => {
      const { project } = snapshot;
      const note=notes.get(analysisNoteId(project.id));
      const alerts=reminders.filter(r=>r.projectId===project.id);
      const report=currentOutcomeText(note);
      return {project,report,headline:report?.title,pinned:!!pins?.includes(project.id),groups:snapshot.projectPlanning?.subprojects?.length?subprojectOverview(snapshot).groups:[],coverId:note?.coverId,settings:note?.projectGuideCover,summary:directorySummary(snapshot,note),alerts,...counts.get(project.id)};
    }).sort((a,b)=>Number(b.pinned)-Number(a.pinned));
  }, [projects,reminders,library.notes,pins,cards]);
  const shown=rows.filter(({project,summary,headline,alerts})=>(!attention||alerts.length)&&
    [project.name,summary.text,headline].some(field=>field?.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  const pending=rows.filter(row=>row.alerts.length).length;
  const lead=shown.filter(r=>r.report).sort((a,b)=>Number(b.pinned)-Number(a.pinned)||
    b.report!.at.localeCompare(a.report!.at))[0];
  const excerpt=useMemo(()=>{
    if(!lead?.report)return '';
    const {title,text}=lead.report;
    const prose=text.slice(0,2400).replace(/^#{1,6}\s+.*$/gmu,'').replace(/\[S\d+\]/gu,'');
    return readableNoteLines(prose).find(line=>line!==title)??'';
  },[lead]);
  return <>
    <DirectoryHeader title="项目空间" icon="check-square">
      <button type="button" className="qd-icon-btn" title="已归档项目" aria-label="已归档项目" aria-haspopup="dialog"
        onClick={()=>showArchive(true)}><Icon name="box" size={16}/></button>
      <button type="button" className="qr-primary-action qr-inbox-create" aria-label="创建项目" onClick={()=>onCreate()}><Icon name="plus" size={14}/>新建项目</button>
    </DirectoryHeader>
    {archive&&<ArchivedProjectsDialog onClose={()=>showArchive(false)}/>}
    <section className="qr-inbox-directory qspace-directory" aria-label="项目空间目录">
      {rows.length ? <>
        {rows.length>1&&<div className="qdir-tools">
          <div className="qd-directory-segments" role="group" aria-label="项目筛选">
            <button type="button" aria-pressed={!attention} onClick={()=>filter(false)}>全部项目 {rows.length}</button>
            <button type="button" aria-pressed={attention} onClick={()=>filter(true)}>等我处理 {pending}</button>
          </div>
          <label className="qd-directory-search"><Icon name="search" size={15}/><input type="search" placeholder="搜索项目与成果" aria-label="搜索项目与成果" value={query} onChange={event=>search(event.target.value)}/></label>
        </div>}
        {!ready&&!error&&<LoadingState size="inline">正在读取项目概述</LoadingState>}
        {ready&&!shown.length&&<div className="qdir-no-result" role="status">{attention&&!pending?'没有待处理的项目':'没有找到匹配的项目'}
          <button type="button" onClick={()=>{search('');filter(false);}}>查看全部项目</button></div>}
        {lead?.report&&<button type="button" className="qdir-feature" aria-label={'继续阅读：'+lead.report.title} onClick={()=>onOpen(lead.project.id)}>
          <span className="qdir-feature-identity"><Icon name={lead.pinned?'pin':'list-bullets'} size={16}/>
            <b>{lead.pinned?'固定成果笔记':'最近成果笔记'}</b><span>{lead.project.name}</span></span>
          <strong>{lead.report.title}</strong>
          {excerpt&&<span className="qdir-feature-lead">{excerpt}</span>}
          <span className="qdir-feature-read">继续阅读 <Icon name="chevron-right" size={15}/></span>
        </button>}
        <ul className="qr-project-table qdir-cards" aria-label="项目空间列表">
          {shown.map(({project,summary,headline,pinned,coverId,settings,alerts,total=0,done=0,groups})=><li key={project.id}>
            <DirectoryCard className="qr-project-open" data-project-id={project.id} aria-label={'打开项目：'+project.name}
              heading={project.name} picture={<DirectoryCover coverId={coverId} project={project} total={total} done={done}/>} onClick={()=>onOpen(project.id)}
              summary={summary.text || (error ? '项目分析暂时无法读取' : !ready ? '' : summary.pending ? '等待分析完成' : '暂无项目概述')}
              metadata={<><span className="qdir-outcome"><Icon name="list-bullets" size={15}/><b>{headline?'成果笔记':'打开成果笔记'}</b>
                {headline&&<span title={headline}>{headline}</span>}<Icon name="chevron-right" size={14}/></span>
                <span>{total?'已完成 '+done+' / '+total+' 项任务':'暂无任务'}</span>{groups.length>0 && <span>{groups.length} 个子项目</span>}{alerts.length>0 && <span className="qdir-alert">等我处理 <span className="qspace-count">{alerts.length}</span></span>}</>}
            />
            {groups.length>0 && <div className="qsub-directory" aria-label={project.name+'的子项目'}>
              {groups.map(group=><button type="button" key={group.id} onClick={()=>onOpen(project.id,group.id)}
                  aria-label={'打开子项目 '+group.name+'，已完成 '+group.done+' / '+group.total+' 项任务'}>
                <Icon name={group.done>0&&group.done===group.total?'check':'folder'} size={14}/>
                <strong>{group.name}</strong><span>{group.done} / {group.total}</span><Icon name="chevron-right" size={13}/>
              </button>)}
            </div>}
            <DirectoryCoverEditor project={project} coverId={coverId} settings={settings} disabled={!ready}/>
            <div className="qdir-actions" data-pinned={pinned||undefined}>
              <button type="button" aria-label={(pinned?'取消固定':'固定')+project.name} aria-pressed={pinned}
                title={pinned?'取消首页固定':'固定到首页成果笔记'} onClick={()=>update({pinnedOutcomes:pinned?
                  pins?.filter(id=>id!==project.id):[project.id,...(pins??[])]})}><Icon name="pin" size={14}/></button>
              <DeleteProjectButton projectId={project.id} title={project.name}/>
            </div>
          </li>)}
        </ul>
      </> : <div className="qr-project-start"><span className="qr-project-start-icon"><Icon name="folder" size={24}/></span><h2>创建第一个项目空间</h2><p>在这里整理资料、安排任务和阅读成果。</p></div>}
    </section>
  </>;
}
