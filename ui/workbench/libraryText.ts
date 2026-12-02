/// <reference lib="es2022.intl" />
import { itineraryDisplayText } from './itineraryText';
import { plainNoteBody } from '../../src/components/knowledge/NoteWriter';

import {readableBlocks} from './NoteBlocks';

const graphemes = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' });

/** The ellipsis consumes one visible character. Leave emoji sequences and accents intact. */
export function cardText(value:string, limit:number) {
  const text=value.replace(/\s+/gu,' ').trim();
  let count=0, ellipsisAt=0;
  for(const unit of graphemes.segment(text)) {
    if(count===limit)return text.slice(0,ellipsisAt)+'…';
    if(count===limit-1)ellipsisAt=unit.index;
    count++;
  }
  return text;
}

/** Present the editor's stored Markdown as a short, readable preview. */
export function readableNoteLines(body:string): string[] {
  const text=itineraryDisplayText(readableBlocks(body))
    .replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1\s*>/giu,' ')
    .replace(/<\/?(?:p|div|br|b|strong|i|em|u|s|del|mark|span|code|pre|h[1-6]|ul|ol|li|blockquote|table|tr|td|th)\b[^>]*>/giu,' ')
    .replace(/!?\[([^\]\n]*)\]\(<?https?:\/\/[^\n)>]+>?(?:\s+"[^"\n]*")?\)/giu,'$1')
    .replace(/^\s*(?:`{3,}|~{3,}).*$/gmu,'');
  return plainNoteBody(text).split(/\r?\n/u).map(line=>line.trim()
    .replace(/^(?:>\s*)+/u,'').replace(/^#{1,6}\s+/u,'')
    .replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/u,'')
    .replace(/^(?:[-=*_]\s*){3,}$/u,'')
    .replace(/^\|?\s*:?-{3,}[^a-z\p{L}\d]*$/u,'')
    .replace(/^\|(.+)\|$/u,(_,cells:string)=>cells.replace(/\s*\|\s*/gu,' · '))
    .replace(/(?<![\p{L}\d])_{1,2}([^_\n]+)_{1,2}(?![\p{L}\d])/gu,'$1')
    .replace(/`([^`\n]+)`/gu,'$1')
    .replace(/\s+/gu,' ').trim()).filter(Boolean);
}
