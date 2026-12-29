import type {MouseEvent,ReactNode,RefObject} from 'react';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import type {WorkTarget} from '../../data/projections/workWriting';

/** The note editor owns the unsent draft. Project choices and submission
 * always belong to the same dispatch form as direct note selections. */
export interface PreparedEditor {
  note:KnowledgeNote;
  optionsOpen:boolean;
  showTeam:()=>void;
  commit:()=>Promise<KnowledgeNote>;
  render:(dispatch:PreparedDispatch)=>ReactNode;
}
export interface PreparedDispatch {
  dialog:RefObject<HTMLDialogElement|null>;
  busy:boolean;
  destination:ReactNode;
  project?:string;
  sub?:string;
  projectLabel:string;
  needsProject:boolean;
  available:ReadonlyMap<string,string>;
  recipients:string[];
  selectedAgent?:string;
  scopeChanged:boolean;
  compose:(content:ReactNode,tools:ReactNode)=>ReactNode;
  schedule?:ReactNode;
  timeLabel:string;
  options:ReactNode;
  optionCount:number;
  files:File[];
  attach:(files:File[])=>void;
  planning:boolean;
  existing:WorkTarget[];
  blocked:string;
  message:ReactNode;
  receipt?:ReactNode;
  submitLabel:string;
  submit:(event:MouseEvent<HTMLButtonElement>)=>void;
}
