import {previewTitle} from './previewText';
import { FormatGlyph, formatsFor, materialFormat } from './collectionPresentation';
import { cachedMaterialInsight } from '../../src/data/materialInsight';
import { resultExcerpt } from '../../src/data/resultExcerpt';
import { guideTitleFont } from './guideTitleFont';
import {useMemo, useRef, useState} from 'react';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {Icon, type IconName} from '../../src/components/ui/Icon';
import type {ProductAttention} from '../../src/data/productAttention';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import type {Snapshot} from '../../src/data/types';
import {useNoteCover} from './coverStore';
import {analysisNoteId} from './projectAnalysisNotes';
import {directorySummary} from './projectDirectorySummary';
import {buildProjectBranches} from './projectBranches';
import {ProjectSpaceTaskDrawer, isProjectSpaceTaskRunning} from './ProjectSpaceTasks';
import {ProjectSpaceGuide, projectGuideSummary} from './ProjectSpaceGuide';
import {CollectionPreviewHeader, type CollectionPreviewMode} from './CollectionPreviewHeader';
import {ProjectSpaceCollection, type OpenCollectionNote} from './ProjectSpaceCollection';
import {getProjectSpaceCollection, projectCollectionIndex} from './projectSpaceCollectionData';
import {ProjectSpaceMilestones} from './ProjectSpaceMilestones';
import {ProjectSpaceBoard} from './ProjectSpaceBoard';
import {ProjectSpaceAttention} from './ProjectSpaceAttention';
import './project-space.css';

const views = [
  {id:'overview', label:'总览', icon:'home'},
  {id:'collection', label:'资料收藏', icon:'bookmark'},
  {id:'guide', label:'成果笔记', icon:'list-bullets'},
] as const satisfies ReadonlyArray<{id:string;label:string;icon:IconName}>;

type View = typeof views[number]['id'];
type Props = {
  snapshot:Snapshot;
  reminders:ProductAttention[];
  onHandleReminder:(id:string)=>void;
  onBack:()=>void;
  onOpenNote:OpenCollectionNote;
  onOpenWorkflow:(taskId:string,itemId?:string)=>void;
};

export function ProjectSpace({snapshot,reminders,onHandleReminder,onBack,onOpenNote,onOpenWorkflow}:Props) {
  const {project}=snapshot;
  const [view,setView]=useState<View>('overview');
  const [creating,setCreating]=useState(false);
  const [itemId,setItemId]=useState<string>();
  const [recentPreview,setRecentPreview]=useState<CollectionPreviewMode>();
  const [sourceKey,setSourceKey]=useState<string>();
  const container=useRef<HTMLElement>(null);
  const {library,ready,error}=useKnowledgeLibrary();
  const analysis=library.notes.find(note=>note.id===analysisNoteId(project.id) && !note.archivedAt);
  const cover=useNoteCover(analysis?.coverId??'mist-2');
  const summary=project.description?.trim() || directorySummary(snapshot,analysis).text;
  const branches=useMemo(()=>buildProjectBranches(snapshot),[snapshot]);
  const sourceBranch=branches.find(branch=>branch.key===sourceKey);
  const tasks=branches.filter(branch=>!branch.itemId);
  const running=new Set(branches.filter(isProjectSpaceTaskRunning).map(branch=>branch.taskId)).size;
  const done=tasks.filter(branch=>branch.tone==='done').length;
  const status=running ? running+' 项任务执行中' : !tasks.length ? '尚无任务' : done===tasks.length ? '任务已全部完成' : '当前无任务执行';
  const items=useMemo(()=>getProjectSpaceCollection(library,project.id,snapshot),[library,project.id,snapshot]);
  const guide=useMemo(()=>projectGuideSummary(snapshot,analysis),[snapshot,analysis]);
  const index=projectCollectionIndex(library,project.id);
  const activeItemIds=new Set(items.map(item=>item.id));
  const activeFolders=index.folders.filter(folder=>folder.itemIds.some(id=>activeItemIds.has(id)));
  const activeTagIds=new Set([...activeFolders.flatMap(folder=>folder.tagIds),
    ...items.flatMap(item=>index.itemTags[item.id]??[])]);
  const headerTags=index.tags.filter(tag=>activeTagIds.has(tag.id)).slice(0,3);
  const purposes=headerTags.length ? headerTags.map(tag=>tag.name) : activeFolders.slice(0,2).map(folder=>folder.name);
  function choose(next:View,selected?:string,fromRecent?:CollectionPreviewMode) {
    setRecentPreview(fromRecent);
    setSourceKey(undefined);
    setItemId(selected);
    setView(next);
    container.current?.scrollTo({top:0});
  }
  function openTask(taskId:string,childId?:string) {
    const branch=branches.find(row=>row.taskId===taskId && row.itemId===childId);
    if(branch) setSourceKey(branch.key);
    else onOpenWorkflow(taskId,childId);
  }
  return <main className="qspace" data-project-view={view} ref={container} aria-label="项目空间">
    {view!=='collection' && <div className="qspace-top qd-detail-titlebar">
      <button type="button" className="qspace-parent" onClick={onBack} aria-label="返回项目空间目录" title="返回项目空间目录"><Icon name="chevron-left" size={17}/></button>
      <span className="qspace-top-project">{cover && <img src={cover} alt=""/>}<strong>{project.name}</strong></span>
      <div className="qspace-top-facts qd-meta-segments" aria-label="项目概况">
        {project.deadline && <span><Icon name="calendar" size={13}/>{project.deadline.slice(0,10)} 截止</span>}
        {project.ownerName && <span><Icon name="user" size={13}/>{project.ownerName}</span>}
        {view==='overview' && <span><Icon name="check-square" size={13}/>{done}/{tasks.length} 项完成</span>}
        {view==='guide' && <span><Icon name="bookmark" size={13}/>{guide.published?'已发布':'成果笔记'}{guide.chapterCount>0&&' · '+guide.chapterCount+' 章'}</span>}
        {purposes.map(name=><span key={name} title="项目资料用途"><Icon name="bookmark" size={12}/>{name}</span>)}
      </div>
    </div>}
    <div className="qspace-inner">
      {view==='overview' ? <header className="qspace-cover">
        {cover && <img alt="" src={cover}/>}
        <div className="qspace-cover-copy">
          <span className="qspace-status"><i data-live={running>0}/>{status}</span>
          <h1>{project.name}</h1>
          {summary && <p>{summary}</p>}
        </div>
      </header> : view==='guide' && <header className="qspace-short"><h1>{project.name}</h1><span>{status}</span></header>}
      {view!=='collection' && <nav className="qspace-nav" aria-label="项目空间页面">
        {views.map(tab=><button key={tab.id} data-view={tab.id} type="button" aria-current={view===tab.id?'page':undefined} onClick={()=>choose(tab.id)}>
          <Icon name={tab.icon} size={15}/>{tab.label}
          {tab.id==='overview' && reminders.length>0 && <span className="qspace-count" aria-label={reminders.length+' 项待处理'}>{reminders.length}</span>}
          {tab.id==='collection'&&ready&&<small>{items.length}</small>}
        </button>)}
      </nav>}
      {view==='overview' && <div className="qspace-columns">
        <ProjectSpaceAttention snapshot={snapshot} reminders={reminders} onHandle={onHandleReminder} onOpenTask={openTask}/>
        <ProjectSpaceBoard branches={branches} reminders={reminders} onOpen={setSourceKey} onCreate={()=>setCreating(true)}/>
        <ProjectSpaceMilestones cover={cover} snapshot={snapshot} branches={branches} onOpen={setSourceKey}/>
        <div className="qspace-side">
          <section className="qspace-exhibit">
            <div className="qspace-section-heading"><h2>成果笔记</h2><Icon name="list-bullets" size={16}/></div>
            <button type="button" className="qspace-guide-link" onClick={()=>choose('guide')}>
              <span className="qspace-guide-cover">
                {cover && <img alt="" src={cover}/>}
                <span className="qspace-guide-status"><Icon name="bookmark" size={12}/>{guide.published?'已发布':guide.chapterCount?'已验收':'待交付'}</span>
              </span>
              <span className="qspace-guide-caption">
                <strong className={guideTitleFont(guide.chapterCount?guide.title:'项目成果')}>{guide.chapterCount?guide.title:'项目成果'}</strong>
                {guide.chapterCount>0 && <small className="qspace-chapter-chip"><Icon name="list-bullets" size={12}/>{guide.chapterCount} 个章节</small>}
                <span className="qspace-guide-excerpt">{guide.excerpt || '任务交付后，在这里阅读成果'}</span>
                <span className="qspace-guide-open">阅读成果笔记<Icon name="arrow-right" size={14}/></span>
              </span>
            </button>
          </section>
          <section className="qspace-recent-section">
            <CollectionPreviewHeader section title="最近收藏" onPreview={mode=>choose('collection',undefined,mode)}>
              <button className="qsc-header-action" type="button" onClick={()=>choose('collection',undefined,'cards')}>查看全部</button>
            </CollectionPreviewHeader>
            {error?<p role="alert">{error}</p>:!ready?<p role="status">正在加载收藏…</p>:items.length?<ul className="qspace-recent">{
              items.slice(0,3).map(item=>{
                const insight=cachedMaterialInsight(library,project.id,item);
                const excerpt=insight?.points[0]?.text || resultExcerpt(item.text,150) || [materialFormat(item),item.noteTitle].filter(Boolean).join(' · ');
                return <li key={item.id}>
                  <button type="button" onClick={()=>choose('collection',item.id,'notes')} aria-label={item.title}>
                    <span className="qspace-recent-icon"><FormatGlyph format={formatsFor(item)[0]}/></span>
                    <span className="qspace-recent-copy"><strong title={item.title}>{previewTitle(item.title)}</strong>{excerpt && <small>{excerpt}</small>}</span>
                    <Icon name="chevron-right" size={14}/>
                  </button>
                </li>;
              })
            }</ul>:<p className="qspace-empty">项目里还没有收藏。</p>}
          </section>
        </div>
      </div>}
      {view==='collection'&&<ProjectSpaceCollection snapshot={snapshot} onBackToProject={()=>choose('overview')} initialItemId={itemId} initialMode={recentPreview} title={recentPreview ? '最近收藏' : '资料收藏'} onOpenNote={onOpenNote} onOpenTask={openTask}/>}
      {view==='guide'&&<ProjectSpaceGuide snapshot={snapshot} onOpenWorkflow={openTask} onOpenMaterial={id=>choose('collection',id)}/>}
      {creating && <HomeTaskDialog projects={[snapshot]} initialProject={project.id} projectLocked onClose={()=>setCreating(false)}/>}
      {sourceBranch && <ProjectSpaceTaskDrawer cover={cover} snapshot={snapshot} branch={sourceBranch}
        onClose={()=>setSourceKey(undefined)}/>}
    </div>
  </main>;
}
