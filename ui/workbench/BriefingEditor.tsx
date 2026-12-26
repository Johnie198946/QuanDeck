import {useRef,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import type {KnowledgeLibrary, KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import type {ProjectCollectionItem} from './projectSpaceCollectionData';
import type {GuideChapter} from './projectSpaceGuideData';
import {chapterView, isGuidePhoto, restoreGuideChapter} from './projectGuideEdits';
import {ChapterEditor} from './ProjectGuideChapter';
import type {ActionReader} from './OutcomeActionText';
import {OutcomeMarkdown,ProjectOutcomeContent} from './ProjectOutcomeNote';

export function briefingEntry(note:KnowledgeNote|undefined,versionId:string|undefined,title:string,text:string) {
  // Hand edits belong to a stable section, independently of a newly generated answer.
  const chapter:GuideChapter={id:'briefing-section:'+title,title,at:'',tasks:[],text:''};
  const entry=chapterView(note,versionId,chapter);
  return {chapter,entry:{...entry,text:entry.edit?.text??text},generated:text};
}
export type BriefingEntry=ReturnType<typeof briefingEntry>;

export function BriefingEditor({item,project,library,materials,active,number,question,guidance,onSelect,onMaterial,reader}:{
  reader?:ActionReader;
  item:BriefingEntry;project:Snapshot['project'];library:KnowledgeLibrary;materials:Map<string,ProjectCollectionItem>;
  active?:boolean;number?:number;question?:string;guidance:string;onSelect?:()=>void;onMaterial?:(id:string)=>void;
}) {
  const {chapter,entry,generated}=item;
  const {title,displayFigure:figure}=entry;
  const [editing,setEditing]=useState(false);
  const [error,setError]=useState('');
  const edit=useRef<HTMLButtonElement>(null);
  function done(){setEditing(false);requestAnimationFrame(()=>edit.current?.focus({preventScroll:true}));}
  async function restore() {
    if(!entry.edit)return;
    try {await restoreGuideChapter(project,entry.key,entry.edit.revision);setError('');done();}
    catch(cause){setError(cause instanceof Error?cause.message:'恢复失败。');}
  }
  return <article className="qbr-module" data-current={active||undefined} data-part={number}>
    <header>
      {number?<h3><button type="button" title={'演示'+title} onClick={onSelect}><span>0{number}</span>{title}</button></h3>:<h3>{title}</h3>}
      {!editing && <button type="button" ref={edit} className="qsg-inline-action" aria-label={'编辑章节「'+title+'」'} onClick={()=>{setEditing(true);onSelect?.();}}><Icon name="pencil" size={14}/>编辑</button>}
    </header>
    {editing?<><p className="qbr-hint">{guidance}</p>
      <ChapterEditor fixedTitle onDone={done} entry={entry} chapter={chapter} project={project} library={library} materials={materials}/></>:
      <>
        {entry.text?<ProjectOutcomeContent inlineOnly text={entry.text} reader={reader} sources={reader?.sources??[]}
          onMaterial={onMaterial} onTask={reader?.onTask}/>:<p className="qbr-hint">{question&&<strong>{question}</strong>}{guidance}</p>}
        {figure && isGuidePhoto(figure.url) && <figure><img src={figure.url} alt={figure.caption || title+'配图'}/>
          <figcaption>{figure.caption}{figure.materialId && onMaterial && <button type="button" className="qsg-inline-action" onClick={()=>onMaterial(figure.materialId!)}>查看图片来源 <Icon name="arrow-right" size={12}/></button>}</figcaption></figure>}
        {entry.edit && <details className="qbr-original"><summary>已手动编辑 · 查看原文</summary>
          {generated?<OutcomeMarkdown text={generated}/>:<p>暂无整理内容。</p>}
          <button className="qsg-inline-action" type="button" onClick={()=>void restore()}>移除手动图文，恢复原文</button>
          {error && <p role="alert">{error}</p>}</details>}
      </>}
  </article>;
}
