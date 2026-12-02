import { useState } from 'react';
import { DeferredNoteImage, isPreviewableNotePicture } from '../../src/components/knowledge/NoteThumbnail';
import { Icon } from '../../src/components/ui/Icon';
import { renderPictureReference } from '../../src/data/pictureComposition';
import { defaultPictureInfo, pictureLegend } from '../../src/data/notePictureGallery';
import type { KnowledgeLibrary } from '../../src/data/knowledgeNotes';
import type { ProjectCollectionItem } from './projectSpaceCollectionData';
import { readGuidePhoto, type GuideFigure } from './projectGuideEdits';

export function GuidePictureChoices({materials,library,busy,onBusy,onChoose,onError}:{
  materials:Map<string,ProjectCollectionItem>; library:KnowledgeLibrary; busy:boolean;
  onBusy:(value:boolean)=>void; onChoose:(figure:GuideFigure)=>void; onError:(message:string)=>void;
}) {
  const [open,setOpen]=useState(false);
  const options=Array.from(materials.values()).flatMap(item=>{
    const note=item.noteId && library.notes.find(note=>note.id===item.noteId && !note.archivedAt);
    if(!note)return [];
    return (item.files || []).filter(isPreviewableNotePicture).map(file=>({item,file,note}));
  });
  if(!options.length)return null;
  async function choose({item,file,note}:typeof options[number]) {
    onBusy(true);onError('');
    try {
      const info=note.pictureGallery?.pictures[file.id] || defaultPictureInfo(file.name);
      const stamped=await renderPictureReference(note.id,file,info);
      onChoose({url:await readGuidePhoto(stamped),caption:pictureLegend(info),materialId:item.id,fullFrame:true});
      setOpen(false);
    } catch(cause){onError(cause instanceof Error?cause.message:'引用图片失败。');}
    finally{onBusy(false);}
  }
  return <div className="qsg-image-choices">
    <button type="button" disabled={busy} aria-expanded={open} aria-label="引用项目图片" title="引用项目图片" onClick={()=>setOpen(!open)}><Icon name="bookmark" size={17}/></button>
    {open && <div className="qsg-image-list" role="group" aria-label="选择项目图片">
      {options.map(option=><button type="button" key={option.item.id+':'+option.file.id} disabled={busy} onClick={()=>void choose(option)}>
        <DeferredNoteImage noteId={option.note.id} file={option.file} alt="" thumbnail/>
        <span>{option.note.pictureGallery?.pictures[option.file.id]?.title || option.file.name}</span>
      </button>)}
    </div>}
  </div>;
}
