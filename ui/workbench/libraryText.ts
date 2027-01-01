/// <reference lib="es2022.intl" />
import {noteMarkdownSections,noteRouteFigure} from '../../src/data/maps/noteMarkdownSections';
import { itineraryDisplayText } from '../../src/data/maps/itineraryText';
import { plainNoteBody } from '../../src/components/knowledge/NoteWriter';

import { readableBlocks } from '../../src/data/noteBlocks';

export {cardText} from './previewText';

/** Present the editor's stored Markdown as a short, readable preview. */
export function readableNoteLines(body:string): string[] {
  const blocks=readableBlocks(body);
  const prose=blocks.includes('quandeck-route')
    ? Array.from(noteMarkdownSections(blocks),section=>section.kind==='route' ? noteRouteFigure(section.text)?.title ?? '行程路线' : section.kind==='inline-map' ? '路线地图' : section.text).join('\n')
    : blocks;
  const text=itineraryDisplayText(prose)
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
