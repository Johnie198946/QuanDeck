import {useState} from 'react';
import {checkedPhotoPages} from '../../data/photoBrief';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import type {StudioTurn} from '../../data/travelStudio';
import {NoteImage} from './NoteMedia';

export function PhotoBriefSources({note,turn}:{note:KnowledgeNote;turn:StudioTurn}){
  const pages=checkedPhotoPages(turn);
  const [open,expand]=useState(false),[issues,filter]=useState(false);
  if(!pages)return null;
  const flagged=pages.filter(p=>p.uncertain);
  return <section className="qn-photo-sources" aria-label="照片来源">
    <details open={open} onToggle={e=>expand(e.currentTarget.open)}>
      <summary>逐图摘录 · {pages.length} 张{flagged.length>0&&' · '+flagged.length+' 张待核对'}</summary>
      {open&&<>
        {!!flagged.length&&flagged.length<pages.length&&<label>
          <input type="checkbox" checked={issues} onChange={e=>filter(e.target.checked)}/>只看待核对
        </label>}
        <div className="qn-photo-pages">
          {(issues?flagged:pages).map(page=>{
            const file=note.attachments.find(f=>f.id===page.fileId);
            return <div key={page.fileId} className="qn-photo-entry">
              {file?<NoteImage noteId={note.id} file={file}/>:<span>原图已移除</span>}
              <div><strong>图 {page.number}</strong><p>{page.text}</p>{page.uncertain&&<p className="qn-photo-issue">待核对 · {page.uncertain}</p>}</div>
            </div>;
          })}
        </div>
      </>}
    </details>
  </section>;
}
