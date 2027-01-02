import {useContext,useEffect,useId,useMemo,useRef,useState} from 'react';
import {desktopHost} from '../../../src/integration/desktop';
import {loadTripImages,publicationResources} from '../../../src/data/tripPublicationPictures';
import {prepareHandbookCovers} from './handbookCovers';
import {readPublicationGuides,type PublicationGuides} from '../../../src/data/tripPublicationGuides';
import {readGuidePage,readSubjectPortrait} from './VisitGuide';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {currentApproval,currentProduction,productionStep} from '../../../src/data/workProduction';
import {workPublication} from '../../../src/data/workPublication';
import {exportStudio,journalReadingCopy} from '../../../src/data/studioExport';
import type {FieldPaper} from '../../../src/data/fieldJournal';
import {journalArt,journalLayout,journalLayouts,type JournalLayout} from '../../../src/data/travelJournal';
import {setJournalLayout} from '../../../src/data/studioStore';
import {message,StudioContext} from './context';
import {editionNames} from '../../../src/data/workEditions';
import {Icon} from '../../../src/components/ui/Icon';
import {useReducedEffects} from '../../../src/components/ui/useReducedEffects';
import {publicationFrameHtml} from '../../../src/components/runtime/sanitizeHtmlDocument';
import './edition-reader.css';

type Props={note:KnowledgeNote;project?:string;onEdit:()=>void;onExport?:()=>void};

export function EditionStatus({note}:{note:KnowledgeNote}){
 const work=note.studio?.work;
 const state=productionStep(note);
 const status=work?.pending?'当前正文 · 不含待采用的修改':state==='archived'?'已归档':
   state==='outline'&&work?.edition?'上次采用的正文':currentApproval(note)?'已确认文案':'排版预览';
 return <span className="editionStatus">{status}</span>;
}

function JournalPicker({note,mist}:{note:KnowledgeNote;mist?:string}){
 const tools=useContext(StudioContext);
 const [opened,show]=useState(false),[waiting,wait]=useState(false);
 const id=useId(),trigger=useRef<HTMLButtonElement>(null);
 const layout=journalLayout(note.studio?.journalLayout);
 const thumbs=useMemo(()=>opened?journalLayouts.map(s=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(journalArt(s.id))):[],[opened]);
 async function change(next:JournalLayout){
   if(waiting||layout.id===next)return;
   wait(true);
   try{await setJournalLayout(note,next)}
   catch(e){tools?.notify(message(e),true)}
   finally{wait(false)}
 }
 return <>
   <button type="button" ref={trigger} className="journal-switch" aria-controls={opened?id:undefined}
     aria-expanded={opened} aria-label={'更换版式，当前为'+layout.name} onClick={()=>show(!opened)}>
     <Icon name="picture" size={15}/>{layout.name}<Icon name="chevron-down" size={12}/>
   </button>
   {opened&&<div className="journal-choices" id={id} role="group" aria-label="选择手记版式" aria-busy={waiting}
     onKeyDown={e=>{
       if(e.key==='Escape'){e.preventDefault();e.stopPropagation();show(false);trigger.current?.focus();return}
       if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
       const buttons=Array.from(e.currentTarget.querySelectorAll('button'));
       const at=buttons.indexOf(document.activeElement as HTMLButtonElement);
       e.preventDefault();buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:
         (at+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length]?.focus();
     }}>
     {journalLayouts.map((s,i)=><button type="button" aria-pressed={s.id===layout.id} key={s.id} aria-disabled={waiting}
       title={s.detail} onClick={()=>void change(s.id)}><img src={s.id==='field'&&mist?mist:thumbs[i]} alt=""/><b>{s.name}</b>
       {s.id===layout.id&&<i><Icon name="check" size={13}/></i>}</button>)}
   </div>}
 </>;
}

// The travel reader can show an explicitly marked pending proposal. It is
// never passed to the exporter or treated as a published document.
export function EditionReader({note,project,onEdit,onExport}:Props){
 const studio=note.studio,travel=studio?.kind==='travel',work=studio?.work;
 const field=travel&&journalLayout(studio.journalLayout).id==='field';
 const reduceMotion=useReducedEffects()&&field;
 const [paper,setPaper]=useState<FieldPaper>();
 useEffect(()=>{
   if(!field||paper)return;
   let current=true;
   // A missing resource chunk still leaves a complete vector edition.
   void import('./fieldPaper').then(m=>{if(current)setPaper(m.fieldPaper)}).catch(()=>{});
   return ()=>{current=false};
 },[field,paper]);
 const tools=useContext(StudioContext);
 const proposal=travel&&tools?.note.id===note.id?tools.proposal:undefined;
 const resources=useMemo(()=>travel?publicationResources(note,proposal):undefined,[travel,note,proposal]);
 const [embedded,embed]=useState<{plan:typeof resources;images?:Map<string,string>;guides:PublicationGuides;covers:Map<string,string>}>();
 useEffect(()=>{
   const read=desktopHost()?.travelPicture;
   if(!resources||!resources.covers.size&&!resources.guides.pages.size&&!resources.guides.subjects.size&&(!resources.previews.size||!read))return;
   const token=new AbortController();
   void readPublicationGuides(resources.guides,{signal:token.signal,readPage:readGuidePage,portrait:readSubjectPortrait}).then(async guides=>{
     if(token.signal.aborted)return;
     const pictures=resources.withGuides(guides);
     const covers=await prepareHandbookCovers(note.id,resources.covers,token.signal);
     if(token.signal.aborted)return;
     const images=pictures.previews.size?await loadTripImages(pictures,read??(async()=>''),token.signal,true,undefined,covers.remaining):undefined;
     if((images?.size||guides.size||covers.images.size)&&!token.signal.aborted)embed({plan:resources,images,guides,covers:covers.images});
   });
   return ()=>token.abort();
 },[resources,note.id]);
 const local=embedded?.plan===resources?embedded:undefined;
 const plan=currentProduction(work),approval=currentApproval(note);
 const state=productionStep(note);
 const kind=work?.edition?.kind||plan?.brief.edition;
 const name=travel?'旅行手记':kind?editionNames[kind]:'笔记';
 const available=travel||
   !!work?.edition||!!approval||state==='edit'||!plan&&!!note.body.trim();
 const html=useMemo(()=>{
   if(!available)return '';
   if(travel)return journalReadingCopy(note,proposal,local?.images,local?.guides,local?.covers,{paper,reduceMotion});
   return !work?exportStudio(note,'html'):workPublication(approval?{...note,updatedAt:approval.at}:note,{project:approval?.project||project});
 },[note,travel,work,project,available,approval,proposal,local,paper,reduceMotion]);
 if(!available)return <section className="qd-edition-empty">
   <Icon name="document" size={36}/>
   <h2>{name}</h2>
   <p>{state==='outline'?'确认提纲并采用正文后，在这里阅读排版好的报告。':'采用正文后，成品会在这里展示。'}</p>
   <button type="button" className="qr-primary-action" onClick={onEdit}>返回正文</button>
 </section>;
 // A fast local read can finish before the first srcdoc navigation commits.
 // Give the illustrated copy its own frame so the earlier navigation cannot
 // leave the placeholder page on screen with the new HTML in the attribute.
 const frameKey=travel?JSON.stringify([note.id,journalLayout(studio.journalLayout).id,!!local,field&&!!paper]):undefined;
 return <section className="qd-edition-reader" aria-label={travel?name:name+'成品'}>
   {onExport&&<div className="editionTools">
     <strong>{name}</strong>
     {travel?<><span className="journal-sync">{proposal?'草案预览':studio.planning?'随行程更新':'图文版'}</span><JournalPicker note={note} mist={paper?.mist}/></>:<EditionStatus note={note}/>}
     <button type="button" onClick={onEdit}><Icon name="pencil" size={14}/>{travel&&!studio?.generated&&!studio?.fromExisting?'查看行程':'返回正文'}</button>
     {!proposal&&<button type="button" onClick={onExport}><Icon name="box" size={14}/>导出</button>}
   </div>}
   <iframe key={frameKey} title={name+'阅读版'} sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={publicationFrameHtml(html)}/>
 </section>;
}
