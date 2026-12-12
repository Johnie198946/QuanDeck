import {useMemo, type ReactNode} from 'react';
import type {AgendaReply} from '../../data/agendaEntryResults';
import type {KnowledgeNote, NoteExpansion} from '../../data/knowledgeNotes';
import {receiptNarrative} from '../../data/receiptNarrative';
import {NoteAnswerBody} from '../knowledge/NoteAnswerBody';
import {TravelReceiptContent} from '../knowledge/TravelReceiptContent';
import {OutputPictures} from '../outputs/ArtifactThumbnail';
import {OutputAssets} from '../outputs/OutputAssets';
import {isVisualDocument, OutputPreview} from '../results/OutputPreview';
import {InlineReceiptPreview, ReceiptFlightLookup, ReceiptNote} from '../results/receiptMarkdownSections';
import {ResultContent} from '../results/ResultDocument';
import {savedReceiptFlightQueries} from '../../../ui/workbench/NoteBlocks';

const emptyImages: ReadonlyMap<string,string> = new Map();

function ReadOnlyReceipt({note, children}: {note?:KnowledgeNote; children:ReactNode}) {
  const saved = useMemo(() => savedReceiptFlightQueries(note?.body ?? ''), [note?.body]);
  return <InlineReceiptPreview.Provider value>
    <ReceiptNote.Provider value={note}><ReceiptFlightLookup.Provider value={id => saved.get(id)}>
      {children}
    </ReceiptFlightLookup.Provider></ReceiptNote.Provider>
  </InlineReceiptPreview.Provider>;
}

export function AgendaAnswerPreview({note, answer}: {note?:KnowledgeNote; answer:NoteExpansion}) {
  return <ReadOnlyReceipt note={note}><NoteAnswerBody full text={answer.answer} expansion={answer}
    files={note?.attachments} noteId={note?.id} imageUrls={emptyImages}/></ReadOnlyReceipt>;
}

export function AgendaResultPreview({result}: {result:AgendaReply}) {
  const {receipt, note, project} = result;
  const entry = receipt.entry;
  const record = entry?.record;
  const original = receiptNarrative(record?.text ?? receipt.text).body;
  const body = note?.receiptEdits?.[receipt.id] ?? original;
  const runId = entry?.inlineAttachments?.length ? undefined : entry?.runId ?? receipt.replyTurn?.runId;
  const files = record?.attachments ?? [];
  const previews = record?.outputId ? files.filter(isVisualDocument) : [];
  const pictureScope = record?.outputId ? {projectId:project.project.id, outputId:record.outputId, files:entry?.inlineAttachments ?? files} : undefined;
  return <ReadOnlyReceipt note={note}>
    <OutputPictures.Provider value={pictureScope}>
      <TravelReceiptContent reply={receipt} body={body} edited={body !== original}>
        {body && <ResultContent text={body} runId={runId}/>}
      </TravelReceiptContent>
    </OutputPictures.Provider>
    {record?.outputId && previews.map(file => <OutputPreview key={file.id} projectId={project.project.id} outputId={record.outputId!} file={file}/>)}
    {record && (files.some(file => !previews.includes(file)) || !!record.links?.length) &&
      <OutputAssets projectId={project.project.id} report={{...record, attachments:files.filter(file => !previews.includes(file))}}/>}
  </ReadOnlyReceipt>;
}
