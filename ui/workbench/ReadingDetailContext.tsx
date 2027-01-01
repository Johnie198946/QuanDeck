import type {ReceiptPlace} from '../../src/data/maps/receiptPlaces';
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { OutputAttachment } from '../../src/data/types';
import type { GoogleNoteRoute, RuntimeAttachmentPreview } from '../../src/integration/desktop';
import type { DocumentMapRoute } from '../../src/data/maps/documentMapRoutes';
import type { ReadingLocation } from '../../src/data/maps/readingPlace';

export type WorkTarget={id:string;closeReader?:()=>void;message?:import('../../src/data/noteDiscussion').MessageQuote; turnId?:string; label?:string; exact?:boolean; selection?:import('../../src/data/knowledgeNotes').NoteSelection};
export type ReadingView = ({kind:'work'} & WorkTarget) | {kind:'updates';line?:number;updateIds?:string[];pin?:string} | {kind:'messages';receiptIds?:string[]} | ({kind:'place'; stayList?:ReceiptPlace[];staySection?:'map'|'rooms'; presentation?:'guide'|'map'; readOnly?:boolean; routeOnly?:boolean; mapRoute?:GoogleNoteRoute} & ReadingLocation) |
  {kind:'calendar'} | {kind:'image';id?:string} | {kind:'files';id?:string;preview?:RuntimeAttachmentPreview};
interface ReadingContext {
  dialogHost?:HTMLElement|null;
  selectedStay?:string;
  filterStays?:(route:GoogleNoteRoute,places:ReceiptPlace[])=>void;
  contents?:import('react').ReactNode;
  writing?:boolean;toggleWriting?:()=>void;
  routeReader?:ReturnType<typeof import('./map/useReadingRoute').useReadingRoute>;
  routeCards?: import('../../src/data/knowledgeNotes').KnowledgeNote['routeCards'];
  stageRouteCard?:(key:string,card:import('../../src/data/maps/noteRouteCards').NoteRouteVersion)=>void;
  open:(view:ReadingView,trigger?:HTMLElement)=>void; cover?:string; title:string; setTitle:(title:string)=>void;
  readReceipt?:(row:import('../../src/data/noteReceipts').NoteReceipt,trigger:HTMLElement,mode?:'work')=>void;
  work:import('./NoteWorkPanel').WorkPanelActions&{
    index:import('../../src/data/projections/noteWorkThreads').WorkThreads;
    target?:WorkTarget; thread?:import('../../src/data/projections/noteWorkThreads').WorkThread;
    turn?:import('../../src/data/projections/noteWorkThreads').WorkTurn;
    panelId:string; embedded:boolean;
    projects:import('../../src/data/types').Snapshot[];
    groups:import('../../src/data/projections/noteWork').NoteWorkGroup[];
    note:import('../../src/data/knowledgeNotes').KnowledgeNote;body:string;active:boolean;collapse:(restore?:boolean)=>void;
  };
  runningTasks?:ReturnType<typeof import('../../src/data/projections/noteTaskProgress').noteTaskProgress>;
  insertCommentAnswer:(id:string)=>Promise<void>;
  setCommentRoutes:(routes:DocumentMapRoute[])=>void;
  configurePlace:(source:HTMLElement)=>void; commitPlace:()=>Promise<unknown>; updates:number; taskReplies?:import('./NoteReplyInbox').ReplyInbox; headerPlace?:{label:string;icon?:import('../../src/components/ui/Icon').IconName;open:(source:HTMLElement)=>void;editable:boolean}; files:OutputAttachment[]; current?:ReadingView;
}
export const ReadingDetailContext=createContext<ReadingContext|undefined>(undefined);
export const useReadingDetail=()=>useContext(ReadingDetailContext);

// Narrow workspaces hide either the paper or the conversation. A modal in a
// hidden panel would make the visible panel inert, including its close button.
export function ReadingDialogLayer({children}:{children:ReactNode}){
  const host=useReadingDetail()?.dialogHost;
  if(host===undefined)return <>{children}</>;
  return host&&createPortal(children,host);
}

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
