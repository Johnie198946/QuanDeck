import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import { NoteCoverPicker } from './NoteCoverPicker';
import { Icon } from '../../src/components/ui/Icon';
import { ReadingToggle, useReadingDetail } from './ReadingDetailContext';
import './note-header.css';

export function ReviewNoteLead({ note, prepareCover }: { note: KnowledgeNote; prepareCover: () => Promise<KnowledgeNote | undefined> }) {
  const ctx = useReadingDetail();
  return <>
    <button type="button" className="qr-note-back" aria-label="返回笔记库" title="返回笔记库"
      onClick={() => window.dispatchEvent(new CustomEvent('quandeck:workbench-open-library', { detail: note.id }))}>
      <Icon name="chevron-left" size={15}/>
    </button>
    <NoteCoverPicker noteId={note.id} title={ctx?.title || note.title} original={note.coverId}
      header cover={ctx?.cover} prepare={prepareCover}/>
  </>;
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function ReviewNoteWhen({ at }: { id: string; at: string }) {
  const ctx = useReadingDetail();
  const place = ctx?.place?.label ?? '未记录地点';
  const date = new Date(at);
  return <div className="qr-note-when" role="group" aria-label="地点与更新时间">
    <button type="button" className="qr-note-place" aria-label={'配置地点 · '+place} aria-haspopup="dialog" title="搜索或编辑地点" onClick={e=>ctx?.configurePlace(e.currentTarget)}>
      <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65">
        <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.3"/>
      </svg>
      <span>{place}</span>
    </button>
    <button type="button" aria-label="查看笔记更新" title={'更新时间 · '+date.toLocaleString('zh-CN')} aria-pressed={ctx?.current?.kind==='updates'} onClick={e=>ctx?.open({kind:'updates'},e.currentTarget)}><Icon name="clock" size={13} className="qr-head-clock"/><time dateTime={at} title={'更新时间 · ' + date.toLocaleString('zh-CN')}>{dateFormat.format(date)}</time>{!!ctx?.updates && <span className="qr-update-count">{ctx.updates}</span>}</button>
    {!!ctx && !ctx.cover && <ReadingToggle/>}
    {!!ctx?.files.length && <button type="button" aria-label="查看笔记附件" title="查看笔记附件" aria-pressed={ctx.current?.kind==='files'} onClick={e=>ctx.open({kind:'files'},e.currentTarget)}><Icon name="attachment" size={14}/></button>}
  </div>;
}
