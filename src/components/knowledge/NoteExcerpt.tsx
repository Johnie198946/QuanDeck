import {memo} from 'react';
import ReactMarkdown, {type Components} from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type {NoteSelection} from '../../data/knowledgeNotes';
import {safeResourceUrl} from '../results/ReplyResourcePreview';
import {answerEmphasis,noteBlankLines} from './answerEmphasis';
import './note-excerpt.css';

// The editor stores the exact range for jumping back to the note. Its first
// or last visible glyph may be just inside a Markdown strong delimiter.
function excerptSource(text:string,selection?:NoteSelection) {
  if (!selection || selection.quote!==text) return text;
  const left=/(?<![\\*])\*\*$/u.test(selection.before);
  const right=/^\*\*(?!\*)/u.test(selection.after);
  if (!left && !right) return text;
  const lines=text.split(/\r?\n/u);
  const unpaired=(line:string)=>[...line.matchAll(/(?<![\\*])\*\*(?!\*)/gu)].length%2===1;
  const both=left && right && lines.length===1;
  return (left && (both || unpaired(lines[0])) ? '**' : '') + text +
    (right && (both || unpaired(lines.at(-1)!)) ? '**' : '');
}

// A quote is read-only. Do not load external images or turn code into active
// cards, and only expose normal web links after an explicit click.
const components:Components={
  a:({href,children})=>{
    const url=safeResourceUrl(href);
    return url ? <a href={url} target="_blank" rel="noopener noreferrer">{children}</a> : <>{children}</>;
  },
  img:({alt})=><span>{alt || '图片'}</span>,
  table:({children})=><div className="qn-excerpt-table" tabIndex={0} role="region" aria-label="原文表格"><table>{children}</table></div>,
};

// A task-list marker is part of the quoted source. Only the outer checkbox
// selects a paragraph, even if that source task is already complete.
const inertComponents:Components={
  ...components,a:({children})=><>{children}</>,
  input:({checked})=><span className="qn-excerpt-task-state">{checked?'已完成':'待办'}</span>,
};

export const NoteExcerpt=memo(function NoteExcerpt({text,selection,inertLinks}:{text:string;selection?:NoteSelection;inertLinks?:boolean}) {
  return <div className="qn-note-excerpt">
    <ReactMarkdown remarkPlugins={[remarkGfm,[noteBlankLines,{compact:true}],answerEmphasis]} components={inertLinks?inertComponents:components}>
      {excerptSource(text,selection)}
    </ReactMarkdown>
  </div>;
});
