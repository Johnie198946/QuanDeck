import {useMemo} from 'react';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {currentApproval,currentProduction,productionStep} from '../../../src/data/workProduction';
import {workPublication} from '../../../src/data/workPublication';
import {exportStudio} from '../../../src/data/studioExport';
import {editionNames} from '../../../src/data/workEditions';
import {Icon} from '../../../src/components/ui/Icon';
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

// Read the same adopted blocks and itinerary used by HTML export. Unaccepted
// offers, unsubmitted comments and the surrounding workspace stay outside it.
export function EditionReader({note,project,onEdit,onExport}:Props){
 const studio=note.studio,travel=studio?.kind==='travel',work=studio?.work;
 const plan=currentProduction(work),approval=currentApproval(note);
 const state=productionStep(note);
 const kind=work?.edition?.kind||plan?.brief.edition;
 const name=travel?'旅行手记':kind?editionNames[kind]:'笔记';
 const available=travel?!!(studio?.generated||studio?.fromExisting||note.projectTripPlan?.days.some(d=>d.items.length)):
   !!work?.edition||!!approval||state==='edit'||!plan&&!!note.body.trim();
 const html=useMemo(()=>{
   if(!available)return '';
   return travel||!work?exportStudio(note,'html'):workPublication(approval?{...note,updatedAt:approval.at}:note,{project:approval?.project||project});
 },[note,travel,work,project,available,approval]);
 if(!available)return <section className="qd-edition-empty">
   <Icon name={travel?'map':'document'} size={36}/>
   <h2>{name}</h2>
   <p>{travel?'安排行程或生成旅行文档后，即可在这里翻阅。':state==='outline'?'确认提纲并采用正文后，在这里阅读排版好的报告。':'采用正文后，成品会在这里展示。'}</p>
   <button type="button" className="qr-primary-action" onClick={onEdit}>{travel?'查看行程':'返回正文'}</button>
 </section>;
 return <section className="qd-edition-reader" aria-label={name+'成品'}>
   {onExport&&<div className="editionTools">
     <strong>{name}</strong>
     {travel?<span>{studio?.planning?'行程预览':'图文版'}</span>:<EditionStatus note={note}/>}
     <button type="button" onClick={onEdit}><Icon name="pencil" size={14}/>{travel&&!studio?.generated&&!studio?.fromExisting?'查看行程':'返回正文'}</button>
     <button type="button" onClick={onExport}><Icon name="box" size={14}/>导出</button>
   </div>}
   <iframe title={name+'阅读版'} sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={publicationFrameHtml(html)}/>
 </section>;
}
