import {memo,useState} from 'react';
import {createPortal} from 'react-dom';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import {deferredView} from '../layout/PageRenderBoundary';
import {ReceiptNote} from '../results/receiptMarkdownSections';
import {ModalDialog,DialogCloseButton} from '../ui/ModalDialog';
import {Icon} from '../ui/Icon';
import '../knowledge/note-answer.css';
import './progress-body.css';

const NoteAnswerBody = deferredView('进展正文', () => import('../knowledge/NoteAnswerBody').then(m => m.NoteAnswerBody), 'inline');
const images = new Map<string,string>();

/** Preserve the receipt's exact source. Slicing a Markdown string can turn a
 * table into prose, lose an image, or truncate a sandboxed HTML document. */
export const ProgressBody=memo(function ProgressBody({text,note,runId}:{
  text:string;note?:KnowledgeNote;runId?:string;
}){
  const [reading,setReading]=useState(false);
  const canExpand=text.length>210 || /\n.*\n.*\n|!\[|\|\s*:?-{2}|<\w+[\s>]|\.html?\)/i.test(text);
  const content=<ReceiptNote.Provider value={note}>
    <NoteAnswerBody text={text} noteId={note?.id} files={note?.attachments} imageUrls={images}
      runId={runId} full richCards/>
  </ReceiptNote.Provider>;
  return <div className="qd-progress-article">
    {content}
    {canExpand && <button type="button" className="qd-progress-read-all" onClick={()=>setReading(true)}>
      <Icon name="expand" size={13}/>阅读全文</button>}
    {reading && createPortal(<ModalDialog className="qd-progress-reader" aria-label="进展全文" onDismiss={()=>setReading(false)}>
      <header><DialogCloseButton label="关闭全文" className="qd-icon-btn" onClick={()=>setReading(false)}/>
        <strong>进展全文</strong></header>
      <article className="qd-progress-article">{content}</article>
    </ModalDialog>,document.body)}
  </div>;
});
