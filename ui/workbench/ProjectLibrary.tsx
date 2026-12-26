import type {ReactNode} from 'react';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {projectWriting} from '../../src/data/projections/projectWriting';
import {publicationArt} from '../../src/data/publicationArt';
import {studioPlaces,subjectCover} from '../../src/data/travelStudio';
import {Icon} from '../../src/components/ui/Icon';
import {Picture} from './studio/Pictures';
import './project-library.css';

type Documents=ReturnType<typeof projectWriting>;

function Cover({note,kind}:{note:KnowledgeNote;kind:Documents[number]['kind']}){
  if(kind==='travel'&&note.studio){
    const choice=subjectCover(studioPlaces(note.studio),note.studio.seed);
    if(choice)return <Picture photos={[choice.photo,...choice.place.profile.photos.filter(p=>p.url!==choice.photo.url)]} alt={choice.place.name}/>;
    return <Icon name="map" size={36}/>;
  }
  if(kind==='note'||kind==='travel')return <Icon name="pencil" size={32}/>;
  const illustration=publicationArt(kind);
  return <img alt="" src={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(illustration)}/>;
}

function description(note:KnowledgeNote){
  const planned=note.studio?.kind==='travel'&&note.projectTripPlan;
  if(planned){
    const occupied=planned.days.filter(d=>d.items.length).length;
    const visits=planned.days.reduce((count,d)=>count+d.items.length,0);
    const when=[planned.schedule?.startDate,planned.days.length+' 天',visits+' 项安排',
      occupied<planned.days.length&&(planned.days.length-occupied)+' 天待安排'].filter(Boolean);
    return when.join(' · ');
  }
  // A mixed note may start with personal reminders unrelated to this project.
  const reminders=new Set(note.todos?.map(t=>t.lineIndex));
  const line=note.body?.split('\n').find((t,i)=>!reminders.has(i)&&t.trim()&&!/^(?:[#|!<]|\[\[)/u.test(t.trim()))||
    (!reminders.size&&note.studio?.seed)||'';
  return line.slice(0,220).replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/[*_]/g,'');
}

export function ProjectLibrary({name,documents,notes,open,tasks,progress,actions}:{
  name:string;documents:Documents;notes:KnowledgeNote[];open:(id:string)=>void;
  tasks:()=>void;progress:string;actions:ReactNode;
}){
  const records=new Map(notes.map(n=>[n.id,n]));
  return <section className="qr-project-books" aria-label="关联的项目文档">
    <header><div><span>项目文档 · {documents.length}</span><h1>{name}</h1></div>
      <div className="qr-project-tools">{actions}
        <button type="button" onClick={tasks}><Icon name="check-square" size={16}/>{progress}<Icon name="chevron-right" size={14}/></button>
      </div>
    </header>
    <div>{documents.map(doc=>{
      const note=records.get(doc.id);
      if(!note)return null;
      const source=documents.find(d=>d.id===note.studio?.work?.sourceNote?.id);
      return <article key={doc.id}>
        <button className="qr-book-open" type="button" aria-label={'打开项目文档 '+doc.title} onClick={()=>open(doc.id)}>
          <span className="qr-book-art"><Cover note={note} kind={doc.kind}/></span>
          <span className="qr-book-copy">
            <small>{[doc.label,doc.sub,doc.pending&&'待采纳',doc.at.slice(0,10)].filter(Boolean).join(' · ')}</small>
            <strong>{doc.title}</strong><span>{description(note)}</span>
          </span><Icon name="chevron-right" size={17}/>
        </button>
        {source&&<button className="qr-book-source" type="button" onClick={()=>open(source.id)} title={source.title}>
          <Icon name="link" size={13}/><span>原稿 · {source.title}</span></button>}
      </article>;
    })}</div>
  </section>;
}
