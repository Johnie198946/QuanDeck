
import {createContext} from 'react';
import type {RuntimeAttachmentPreview} from '../../integration/desktop';
import type {WorkDocument} from '../../data/projections/noteWork';
export type FilePreviewActions={
  files?:WorkDocument[];
  ask?:(value:string)=>void;
  outline?:(file:WorkDocument,slides:string[][],version?:string)=>void;
  graphic?:(data:RuntimeAttachmentPreview)=>void;
};
export const AttachmentActions=createContext<FilePreviewActions|undefined>(undefined);
