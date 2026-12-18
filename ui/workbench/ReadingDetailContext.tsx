import type {ReceiptPlace} from '../../src/data/maps/receiptPlaces';
import { createContext, useContext } from 'react';
import type { OutputAttachment } from '../../src/data/types';
import type { GoogleNoteRoute, RuntimeAttachmentPreview } from '../../src/integration/desktop';
import type { DocumentMapRoute } from '../../src/data/maps/documentMapRoutes';
import type { ReadingLocation } from '../../src/data/maps/readingPlace';

export type ReadingView = {kind:'chat';id?:string} | {kind:'comments'; id?:string;reveal?:boolean} | {kind:'updates';line?:number;updateIds?:string[];pin?:string} | {kind:'messages';receiptIds?:string[]} | ({kind:'place'; stayList?:ReceiptPlace[];staySection?:'map'|'rooms'; presentation?:'guide'|'map'; readOnly?:boolean; routeOnly?:boolean; mapRoute?:GoogleNoteRoute} & ReadingLocation) |
  {kind:'calendar'} | {kind:'image';id?:string} | {kind:'files';id?:string;preview?:RuntimeAttachmentPreview};
interface ReadingContext {
  selectedStay?:string;
  filterStays?:(route:GoogleNoteRoute,places:ReceiptPlace[])=>void;
  writing?:boolean;toggleWriting?:()=>void;
  routeReader?:ReturnType<typeof import('./map/useReadingRoute').useReadingRoute>;
  routeCards?: import('../../src/data/knowledgeNotes').KnowledgeNote['routeCards'];
  stageRouteCard?:(key:string,card:import('../../src/data/maps/noteRouteCards').NoteRouteVersion)=>void;
  open:(view:ReadingView,trigger?:HTMLElement)=>void; chatActive?:boolean; chatHost?:HTMLElement|null; chatTarget?:string; cover?:string; title:string; setTitle:(title:string)=>void;
  readReceipt?:(row:import('../../src/data/noteReceipts').NoteReceipt,trigger:HTMLElement,mode?:'chat')=>void;
  work?:import('./NoteWorkPanel').WorkPanelActions&{
    groups:import('../../src/data/projections/noteWork').NoteWorkGroup[];
    note:import('../../src/data/knowledgeNotes').KnowledgeNote;body:string;active:boolean;back?:()=>void;
  };
  taskProgress?:import('react').ReactNode;
  runningTasks?:ReturnType<typeof import('../../src/components/knowledge/NoteTaskProgress').noteTaskProgress>;
  commentFilter?:'all'|'ai'|'mine'; insertCommentAnswer:(id:string)=>Promise<void>;
  commentHost?:HTMLElement | null; commentPanelId:string; commentsActive:boolean; commentTarget?:{id:string;reveal?:boolean}; setCommentRoutes:(routes:DocumentMapRoute[])=>void;
  configurePlace:(source:HTMLElement)=>void; commitPlace:()=>Promise<unknown>; updates:number; taskReplies?:import('./NoteReplyInbox').ReplyInbox; headerPlace?:{label:string;open:(source:HTMLElement)=>void;editable:boolean}; files:OutputAttachment[]; current?:ReadingView;
}
export const ReadingDetailContext=createContext<ReadingContext|undefined>(undefined);
export const useReadingDetail=()=>useContext(ReadingDetailContext);

export function ReadingCover() {
  const ctx=useReadingDetail();
  if(!ctx?.cover) return null;
  return <div className="qr-reading-cover">
    <div className="qr-cover-picture"><img src={ctx.cover} alt="笔记封面"/></div>
    <textarea aria-label="封面标题" rows={1} maxLength={100} placeholder="笔记标题" value={ctx.title==='未命名'?'':ctx.title}
      onKeyDown={e=>{if(e.key==='Enter' && !e.nativeEvent.isComposing)e.preventDefault();}}
      onChange={e=>ctx.setTitle(e.target.value.replace(/[\r\n]+/g,' '))}/>
  </div>;
}
