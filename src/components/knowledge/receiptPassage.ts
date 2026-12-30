import type { ReceiptClipSource } from '../../data/knowledgeNotes';
import { selectedMarkdown } from './NoteRevisionActions';
import type { SelectedPassage } from './noteSelectionRange';

export interface ReceiptPassage {
  selectedText?:string;
  material?:import('../../data/projections/noteWork').WorkText;
  sectionText?:string;
  label:string;
  body:string;
  receiptSource:ReceiptClipSource;
}

export function receiptPassage(noteId:string, range:Range):SelectedPassage | undefined {
  const selection=window.getSelection();
  if (!selection || range.collapsed) return;
  const element=range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const root=element?.closest<HTMLElement>('.qnr-content,.qd-delivery-body');
  const record=root?.closest<HTMLElement>('[data-clip-receipt]');
  if (!root || !record || record.dataset.clipNote!==noteId || !root.contains(range.endContainer)) return;
  if (element?.closest('button,summary,input,textarea')) return;
  const label=selection.toString().trim();
  if (!label) return;
  const prefix=range.cloneRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(range.startContainer,range.startOffset);

  const headings=Array.from(root.querySelectorAll<HTMLElement>('[data-receipt-section]'));
  const heading=headings.find(el=>{
    if(!range.intersectsNode(el))return false;
    const text=el.textContent?.trim()??'';
    const title=text.replace(/^\d+[.．、)）]\s*/,'');
    const name=title.split(/[｜|]/,1)[0].trim();
    return label===text || label===title || (!!name && label===name);
  });
  const atStart=headings.filter(el=>el.contains(range.startContainer) || range.comparePoint(el,0)<0).at(-1);
  const atEnd=headings.filter(el=>el.contains(range.endContainer) || range.comparePoint(el,0)<=0).at(-1);
  const section=heading || (atStart===atEnd ? atStart : undefined);
  const before=prefix.cloneContents();
  before.querySelectorAll('button,summary,input,textarea,[data-clip-photo],[aria-hidden=true]').forEach(control=>control.remove());
  const offset=(before.textContent??'').length + (range.toString().match(/^\s*/)?.[0].length??0);
  const {clipReceipt,clipProject,clipTask}=record.dataset;
  if(!clipReceipt || !clipProject || !clipTask) return;
  // A heading collects its whole section in project favourites. Appending to
  // the note always uses only the highlighted range.
  const selectedText=selectedMarkdown(root,{includeReplyPhotos:true})||label;
  const passage:ReceiptPassage={
    sectionText:section?.dataset.receiptSection,
    label,selectedText,body:heading?.dataset.receiptSection || selectedText,
    receiptSource:{receiptId:clipReceipt,projectId:clipProject,taskId:clipTask,quote:label,offset},
  };
  return {receipt:passage, range:range.cloneRange(), label, selection:{quote:label,offset,before:'',after:''}};
}
