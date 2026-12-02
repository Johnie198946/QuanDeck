import { GuidePictureChoices } from './GuidePictureChoices';
import { guideTitleFont } from './guideTitleFont';
import { useRef, useState } from 'react';
import { OutputPictures, StoredPicture } from '../../src/components/outputs/ArtifactThumbnail';
import { OutputAssets } from '../../src/components/outputs/OutputAssets';
import { OutputPreview, isVisualDocument } from '../../src/components/results/OutputPreview';
import { ResultContent } from '../../src/components/results/ResultDocument';
import { Icon } from '../../src/components/ui/Icon';
import type { KnowledgeNote, KnowledgeLibrary } from '../../src/data/knowledgeNotes';
import type { Snapshot } from '../../src/data/types';
import { chapterView, guideSourceHash, isGuidePhoto, readGuidePhoto, saveGuideChapter, type GuideFigure } from './projectGuideEdits';
import type { GuideChapter } from './projectSpaceGuideData';
import type { ProjectCollectionItem } from './projectSpaceCollectionData';

interface ChapterProps {
  snapshot:Snapshot;chapter:GuideChapter;onOpenWorkflow:(id:string,itemId?:string)=>void;
  material?:ProjectCollectionItem;onOpenMaterial?:(id:string)=>void;
}
function Sources({chapter,material,onOpenWorkflow,onOpenMaterial}:ChapterProps) {
  if (!chapter.tasks.length && !material) return null;
  return <footer className="qsg-sources"><span>来源</span>{chapter.tasks.map(task=>task.archived
    ? <span className="qsg-chip" data-kind="archive" key={task.key}><Icon name="box" size={13}/>{task.title} · 已归档</span>
    : <button className="qsg-chip" data-kind="task" type="button" key={task.key} onClick={()=>onOpenWorkflow(task.id,task.itemId)}>
      <Icon name="check-square" size={14}/>{task.title}<Icon name="chevron-right" size={12}/></button>)}
    {material && onOpenMaterial && <button className="qsg-chip" type="button" data-kind="material" onClick={()=>onOpenMaterial(material.id)}>
      <Icon name="bookmark" size={14}/>{material.title}<Icon name="chevron-right" size={12}/></button>}</footer>;
}

export function GuideContent({chapter,snapshot,text,omit}:Pick<ChapterProps,'chapter'|'snapshot'> & {text:string;omit?:string}) {
  const files=chapter.attachments??[];
  const rest=files.filter(file=>file.id!==omit),previews=chapter.outputId?rest.filter(isVisualDocument):[];
  const other=rest.filter(file=>!previews.includes(file));
  return <>
    {text && <OutputPictures.Provider value={chapter.outputId?{projectId:snapshot.project.id,outputId:chapter.outputId,files,publishedAttachment:chapter.publishedAttachment}:undefined}>
      <ResultContent text={text}/>
    </OutputPictures.Provider>}
    {previews.map(file=><OutputPreview key={file.id} projectId={snapshot.project.id} outputId={chapter.outputId!} file={file} publishedAttachment={chapter.publishedAttachment}/>)}
    {(!!chapter.links?.length||other.length>0) && <OutputAssets projectId={snapshot.project.id} report={{...chapter,attachments:other}}/>}
  </>;
}

export function PendingGuideContent(props:ChapterProps) {
  return <><GuideContent {...props} text={props.chapter.text}/><Sources {...props}/></>;
}

interface EditProps {library:KnowledgeLibrary;chapter:GuideChapter;project:Snapshot['project'];entry:ReturnType<typeof chapterView>;materials:Map<string,ProjectCollectionItem>;onDone:()=>void}
function ChapterEditor({chapter,project,entry,materials,library,onDone}:EditProps) {
  const [sourceHash]=useState(()=>guideSourceHash(chapter));
  const [base]=useState(entry),[title,setTitle]=useState(entry.title),[text,setText]=useState(entry.text);
  const [figure,setFigure]=useState<GuideFigure|null|undefined>(entry.edit?.figure),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const uploadRef=useRef<HTMLInputElement>(null);
  const displayFigure=figure===undefined?base.figure:figure;
  async function upload(file:File) {
    setBusy(true);setError('');
    try {setFigure({url:await readGuidePhoto(file),caption:''});}
    catch(e){setError(e instanceof Error?e.message:'配图读取失败。');}
    finally {setBusy(false);}
  }
  async function save() {
    setBusy(true);setError('');
    try {
      if (sourceHash!==guideSourceHash(chapter)) throw Error('章节原件有更新，请保留修改，重新打开编辑。');
      await saveGuideChapter(project,base.key,base.revision,{title,text,figure,sourceHash});
      onDone();
    } catch(e){setError(e instanceof Error?e.message:'章节保存失败。');setBusy(false);}
  }
  return <form className="qsg-editor qd-form-fields" aria-label="编辑章节" onSubmit={e=>{e.preventDefault();void save();}}>
    <label>章节标题<input value={title} disabled={busy} required autoFocus onChange={e=>setTitle(e.target.value)}/></label>
    <label>正文<textarea rows={8} value={text} disabled={busy} onChange={e=>setText(e.target.value)}/></label>
    {displayFigure && <div className="qsg-editor-photo"><img src={displayFigure.url} alt="当前章节配图"/><label>图片说明
      <input value={displayFigure.caption} disabled={busy} onChange={e=>setFigure({...displayFigure,caption:e.target.value})}/></label></div>}
    {displayFigure && materials.size>0 && <label>配图来源
      <select className="qd-select" value={displayFigure.materialId??''} disabled={busy} onChange={e=>setFigure({...displayFigure,materialId:e.target.value||undefined})}>
        <option value="">选择项目资料（可选）</option>{Array.from(materials.values(),item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>}
    <div className="qsg-editor-media"><button type="button" disabled={busy} title={displayFigure?'更换配图':'上传配图'} aria-label={displayFigure?'更换配图':'上传配图'} onClick={()=>uploadRef.current?.click()}><Icon name="picture" size={17}/></button>{displayFigure && <button type="button" disabled={busy} title="移除配图" aria-label="移除配图" onClick={()=>setFigure(null)}><Icon name="trash" size={17}/></button>}
      <GuidePictureChoices materials={materials} library={library} busy={busy} onBusy={setBusy} onChoose={setFigure} onError={setError}/>
      <input type="file" hidden ref={uploadRef} accept="image/jpeg,image/png,image/webp,image/gif,image/avif" onChange={e=>{
        const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void upload(file);
      }}/></div>
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" disabled={busy} onClick={onDone}>取消</button>
      <button className="qsg-primary" type="submit" disabled={busy||!title.trim()}>{busy?'处理中…':'保存章节'}</button></footer>
  </form>;
}

interface Props extends ChapterProps {library:KnowledgeLibrary;note?:KnowledgeNote;versionId?:string;headingId:string;index:number;materialById:Map<string,ProjectCollectionItem>}
export function ProjectGuideChapter({library,note,versionId,headingId,index,materialById,...props}:Props) {
  const {chapter,snapshot}=props;
  const entry=chapterView(note,versionId,chapter);
  const [editing,setEditing]=useState(false),[original,setOriginal]=useState(false);
  const editTrigger=useRef<HTMLButtonElement>(null);
  const title=original?chapter.title:entry.title,text=original?chapter.text:entry.text;
  const figure=original?entry.figure:entry.displayFigure;
  const photo=figure && isGuidePhoto(figure.url) ? figure : undefined;
  const file=!photo && (original || entry.edit?.figure!==null) && chapter.outputId
    ? chapter.attachments?.find(file=>/^image\/(?:png|jpe?g|webp|gif)$/i.test(file.type) && !text.includes(file.id) && !text.includes(file.name)) : undefined;
  const done=()=>{setEditing(false);setOriginal(false);requestAnimationFrame(()=>editTrigger.current?.focus({preventScroll:true}));};
  return <article className={'qsg-chapter'+(index%2?' qsg-reverse':'')} aria-labelledby={headingId} data-illustrated={!!photo||!!file}>
    <header className="qsg-chapter-head"><h3 className={guideTitleFont(title)} id={headingId} tabIndex={-1}>{title}</h3>
      {!editing && <div>{entry.edit && <button onClick={()=>setOriginal(!original)}>{original?'查看编辑稿':'查看原件'}</button>}
        <button type="button" ref={editTrigger} aria-label={'编辑章节「'+entry.title+'」'} onClick={()=>{setOriginal(false);setEditing(true);}}>
          <Icon name="pencil" size={14}/>编辑</button></div>}</header>
    {editing ? <ChapterEditor library={library} chapter={chapter} project={snapshot.project} entry={entry} materials={materialById} onDone={done}/> : <>
      {entry.edit && <small className="qsg-edit-state">{original?(versionId?'发布原件':'验收原件'):'章节编辑稿'}</small>}
      <div className="qsg-spread"><div className="qsg-body"><GuideContent chapter={chapter} snapshot={snapshot} text={text} omit={file?.id}/></div>
        {(photo||file) && <figure data-uncropped={photo?.fullFrame || undefined}>{photo?<img src={photo.url} alt={photo.caption} loading="lazy"/>:
          <StoredPicture projectId={snapshot.project.id} outputId={chapter.outputId!} file={file!} publishedAttachment={chapter.publishedAttachment}/>}
          {(photo?.caption||file?.name) && <figcaption>{photo?.caption||file?.name}</figcaption>}</figure>}</div>
      <Sources {...props} material={figure?.materialId?materialById.get(figure.materialId):undefined}/>
    </>}
  </article>;
}
