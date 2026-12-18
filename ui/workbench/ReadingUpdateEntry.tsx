import {answerAnnotationScope,HtmlAnnotationScope} from '../../src/components/runtime/HtmlAnnotationContext';
import {NoteResultCard,ContinueInChat} from '../../src/components/knowledge/NoteResultCard';
import {NoteAnswerCopyButton} from '../../src/components/knowledge/NoteAnswerCopyButton';
import {resultExcerpt} from '../../src/data/resultPresentation';
import { useState } from 'react';
import { NoteAnswerBody } from '../../src/components/knowledge/NoteAnswerBody';
import { NoteResultTray } from '../../src/components/knowledge/NoteResultTray';
import { useReadingDetail } from './ReadingDetailContext';
import { ResultMarkdown } from '../../src/components/results/ResultDocument';
import type { OutputAttachment } from '../../src/data/types';
import type { KnowledgeLibrary, NoteExpansion } from '../../src/data/knowledgeNotes';
import { Icon } from '../../src/components/ui/Icon';
import type { ReadingUpdate } from './readingUpdates';

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

const noImages:ReadonlyMap<string,string>=new Map();
type NoteMedia = { noteId?:string; library?:KnowledgeLibrary; files?:OutputAttachment[]; imageUrls?:ReadonlyMap<string,string> };
function AnswerText({answer,imageUrls=noImages,...media}:NoteMedia & {answer:NoteExpansion}) {
  return <div className="qr-update-document"><NoteAnswerBody text={answer.answer} expansion={answer} imageUrls={imageUrls} full {...media}/></div>;
}

export function AnswerInsert({answer,onInsert}:{answer:NoteExpansion;onInsert:(id:string)=>Promise<void>}){
  const [saving,setSaving]=useState(false),[error,setError]=useState('');
  async function addAnswer() {
    setSaving(true);setError('');
    try {await onInsert(answer.id);}
    catch(cause){setError(cause instanceof Error?cause.message:'暂时无法插入正文。');}
    finally{setSaving(false);}
  }
  return <><div className="qr-answer-actions"><button type="button" className="qnr-answer-insert" disabled={saving || !!answer.insertedIntoBodyAt} onClick={()=>void addAnswer()}>
        <Icon name={answer.insertedIntoBodyAt?'check':'plus'} size={14}/>{answer.insertedIntoBodyAt?'已加入正文':'加入正文'}
      </button></div>{error && <p role="alert">{error}</p>}</>;
}

export function ReadingAnswerMessage({answer,expanded,onSelect,onInsert,inline,...media}:NoteMedia & {answer:NoteExpansion;inline?:boolean;expanded:boolean;onSelect:()=>void;onInsert:(id:string)=>Promise<void>}) {
  const reading=useReadingDetail();
  const compact=inline && !expanded;
  const excerpt=resultExcerpt(answer.answer,72);
  return <NoteResultCard resultKind="answer" data-answer-id={answer.id} data-kind="成果" icon="reply" expanded={expanded} onSelect={onSelect}
    data-preview={compact?'compact':undefined} contextTitle={compact?answer.question:undefined}
    label={answer.sourceIdeaId ? '想法回答' : '选段回答'} title={compact?'':answer.question} excerpt={excerpt || answer.question}
    metadata={<>{!compact && answer.discussionProjectName && <span className="qnr-project">{answer.discussionProjectName}</span>}
      <time dateTime={answer.at}>{dateFormat.format(new Date(answer.at))}</time></>}>
      <NoteAnswerCopyButton answer={answer.answer} noteId={media.noteId} files={media.files}/>
      {reading && !answer.sourceIdeaId && <ContinueInChat onOpen={trigger=>reading.open({kind:'work',id:'answer:'+answer.id},trigger)}/>}
      <HtmlAnnotationScope scope={reading && media.noteId && !answer.sourceIdeaId ? answerAnnotationScope(media.noteId,answer.id) : undefined}
        onAdd={()=>reading?.open({kind:'work',id:'answer:'+answer.id})}><AnswerText answer={answer} {...media}/></HtmlAnnotationScope>
      <AnswerInsert answer={answer} onInsert={onInsert}/>
  </NoteResultCard>;
}

export function ReadingUpdateEntry({ update,...media }: NoteMedia & { update: ReadingUpdate }) {
  const reading=useReadingDetail();
  const date = new Date(update.at);
  const revision = update.id.startsWith('change-');
  const icon = update.id.startsWith('answer-') ? 'reply' : update.id.startsWith('progress-') ? 'clock' : 'pencil';
  return <li className="qr-update-entry">
    <span className="qr-update-symbol" aria-hidden="true"><Icon name={icon} size={15}/></span>
    <div className="qr-update-copy" role={update.answer ? 'group' : undefined}
      aria-label={update.answer ? (update.answer.sourceIdeaId ? '想法回答更新' : '选段回答更新') : undefined}>
      {revision ? <span className="qr-change-sr">{update.label}</span> :
        <strong className="qr-update-label">{update.answer?.sourceIdeaId ? '想法回答' : update.label}</strong>}
      {update.text && revision && <p className="qr-update-new">
        <span className="qr-update-green-check" aria-hidden="true"><Icon name="check" size={10}/></span>
        <span><span className="qr-change-sr">更新内容：</span>{update.text}</span>
      </p>}
      {update.answer ? reading && media.noteId ?
        <NoteResultTray noteId={media.noteId} answer={update.answer} files={media.files} imageUrls={media.imageUrls}
          open={trigger=>reading.open({kind:'messages',receiptIds:[update.id]},trigger)}/> :
        <details><summary>{update.answer.question}</summary><AnswerText answer={update.answer} {...media}/></details>
        : !revision && update.text && <div className="qr-update-document"><ResultMarkdown text={update.text}/></div>}
      {(update.before || revision && update.text) && <p className="qr-update-before">
        <span className="qr-change-sr">原内容：</span>{update.before ? <del>{update.before}</del> : <span>--</span>}
      </p>}
      {Number.isFinite(date.getTime()) && <time dateTime={update.at}>{dateFormat.format(date)}</time>}
    </div>
  </li>;
}
