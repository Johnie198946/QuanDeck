import { plainNoteBody } from '../../src/components/knowledge/NoteWriter';
import { ReviewSearch } from './ReviewSearch';
import './list-review.css';

interface Entry {
  note: { id: string; title: string; body: string };
  group: string;
  label: string;
}

interface Props {
  group?: string;
  query: string;
  onQuery: (text: string) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  entries: Entry[];
  selectedId?: string;
  onSelect: (id: string) => void;
}

export function noteExcerpt(body: string, query: string) {
  const text = plainNoteBody(body)
    .replace(/^[ \t]*(?:>[ \t]*)+/gm, '')
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '')
    .replace(/^[ \t]*(?:`{3,}|~{3,}).*$/gm, '')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\s+/g, ' ').trim();
  const at = text.toLocaleLowerCase().indexOf(query.trim().toLocaleLowerCase());
  const start = Math.max(0, at - 10);
  return (start ? '…' : '') + text.slice(start, start + 90);
}

export function ListReview({ group, query, onQuery, open, onOpen, entries, selectedId, onSelect }: Props) {
  return <div className="qr-list-heading" role="group" aria-label={group}>
    <ReviewSearch title="搜索笔记" inputLabel="筛选笔记" placeholder="搜索标题或正文" noMatches="没有匹配的笔记" empty="写下第一篇笔记，就会出现在这里。"
      entries={open ? entries.map(({note,group,label})=>({id:note.id,title:note.title,meta:group+' · '+label,excerpt:noteExcerpt(note.body,query)})) : []}
      query={query} onQuery={onQuery} open={open} onOpen={onOpen} selectedId={selectedId} onSelect={onSelect}/>
  </div>;
}
