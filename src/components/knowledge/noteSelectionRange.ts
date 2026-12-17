import {linkPassage} from './sharedLinks';
import { locateSelection, makeSelection, type NoteSelection } from '../../data/knowledgeNotes';

// Keep the Markdown parser's offsets in the hidden preview. The live editor gets plain text
// nodes, so metadata and AI controls never end up in a saved note.
interface MarkdownNode {
  type: string; value?: string; children?: MarkdownNode[]; tagName?: string;
  properties?: Record<string, unknown>;
  position?: { start: { offset?: number; line?: number }; end: { offset?: number } };
}
export function markNoteSource(options?:{isCardCode:(value:string,classes:unknown)=>boolean}) {
  return (root: MarkdownNode) => {
    function visit(parent: MarkdownNode) {
      if (parent.type === 'element' && parent.position?.start.line) {
        parent.properties = { ...parent.properties, 'data-note-line': parent.position.start.line - 1 };
      }
      // Structured code nodes are hydrated as non-editable cards in the live writer.
      // Their JSON must not shift later text offsets in the hidden Markdown index.
      if (parent.tagName==='code' && options?.isCardCode(parent.children?.[0]?.value ?? '',parent.properties?.className)) {
        parent.properties = {...parent.properties,'data-note-card-source':true};
        return;
      }
      if (!parent.children) return;
      parent.children = parent.children.map(child => {
        if (child.type !== 'text') { visit(child); return child; }
        if (!child.value?.trim()) return child;
        const span = child.position ?? (parent.children?.length === 1 ? parent.position : undefined);
        if (span?.start.offset === undefined || span.end.offset === undefined) return child;
        return { type: 'element', tagName: 'span', properties: {
          'data-source-start': span.start.offset, 'data-source-end': span.end.offset,
        }, children: [child] };
      });
    }
    visit(root);
    for (const block of root.children ?? []) {
      if (block.type === 'element' && block.position?.end.offset !== undefined)
        block.properties = {...block.properties,'data-note-block-end':block.position.end.offset};
    }
  };
}

const significant = (value: string) => value.replace(/[\s\u200b]/g, '');
function editorTexts(editor: HTMLElement) {
  const result: Text[] = [];
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!node.parentElement?.closest('[contenteditable="false"]') && significant(node.data)) result.push(node);
  }
  return result;
}

// Markdown escapes and entities can occupy several source characters for a single glyph.
type SourceGlyph = { start: number; end: number; char: string };
const sourceIndex = new WeakMap<HTMLElement, { body: string; glyphs: SourceGlyph[] }>();
function sourceGlyphs(seed: HTMLElement, body: string) {
  const indexed = sourceIndex.get(seed);
  if (indexed?.body === body) return indexed.glyphs;
  const glyphs: SourceGlyph[] = [];
  const decoder = document.createElement('textarea');
  for (const span of seed.querySelectorAll<HTMLElement>('[data-source-start]')) {
    if (span.closest('[data-note-link],[data-note-file]')) continue;
    const first = Number(span.dataset.sourceStart), limit = Number(span.dataset.sourceEnd);
    const label = span.textContent || '', raw = body.slice(first, limit);
    const literal = raw === label;
    let at = 0;
    for (let i = 0; i < label.length; i++) {
      let from = at, end = at + 1;
      if (!literal && raw[at] === '\\' && raw[at+1] === label[i]) end++;
      else if (!literal && raw[at] === '&' && /^&(?:#\d+|#x[\da-f]+|[a-z]\w*);/i.test(raw.slice(at,at+48))) {
        const entity = raw.slice(at, raw.indexOf(';',at)+1);
        decoder.innerHTML = entity;
        const decoded = decoder.value;
        if (decoded && label.startsWith(decoded,i)) {
          end = at + entity.length;
          for (let part = 0; part < decoded.length; part++) if (significant(decoded[part])) glyphs.push({ start:first+at, end:first+end, char:decoded[part] });
          i += decoded.length - 1; at = end; continue;
        }
      } else if (raw[at] !== label[i]) {
        const found = raw.indexOf(label[i],at);
        if (found < 0) { if (significant(label[i])) return []; continue; }
        from = found; end = found + 1;
      }
      if (significant(label[i])) glyphs.push({start:first+from, end:first+end, char:label[i]});
      at = end;
    }
  }
  sourceIndex.set(seed, { body, glyphs });
  return glyphs;
}

// Chromium can put the endpoints of Select All inside the first and last
// editable blocks, leaving empty wrappers or a trailing <br> outside the range.
function hasNoteContent(fragment: DocumentFragment) {
  fragment.querySelectorAll('[data-note-result-tray]').forEach(tray=>tray.remove());
  return !!fragment.textContent?.trim() ||
    !!fragment.querySelector('img,hr,input,[data-note-file],[data-note-link],[data-note-remote-image]');
}

const noteImages = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLImageElement>('img[data-note-image]'))
  .filter(image=>!image.closest('[data-note-result-tray]'));

function indexedImages(editor: HTMLElement, seed: HTMLElement) {
  const images = noteImages(editor), indexed = noteImages(seed);
  if (images.length !== indexed.length || images.some((image,i)=>image.dataset.noteImage !== indexed[i].dataset.noteImage)) return [];
  return images.map((image,i)=>({image,start:Number(indexed[i].dataset.noteImageStart),end:Number(indexed[i].dataset.noteImageEnd)}));
}

export interface SelectedPassage { receipt?: import('./receiptPassage').ReceiptPassage; selection: NoteSelection; range: Range; label: string; pictures?: true }
export function notePassage(editor: HTMLElement, seed: HTMLElement, body: string, range: Range): SelectedPassage | undefined {
  const fragment = range.cloneContents();
  if(range.startContainer===range.endContainer && range.endOffset===range.startOffset+1){
    const single=range.startContainer.childNodes[range.startOffset];
    if(single instanceof HTMLElement && single.dataset.noteFile){
      // A selected card is one source reference. The contentEditable=false
      // preview contains buttons and extracted text that must never be saved.
      const id=single.dataset.noteFile;
      const peers=Array.from(editor.querySelectorAll<HTMLElement>('[data-note-file]'))
        .filter(el=>el.dataset.noteFile===id&&!el.closest('[data-note-result-tray]'));
      const matches=[...body.matchAll(/(?<!!)\[([^\]\n]*)\]\(attachment:([a-z0-9-]{1,80})\)/giu)].filter(m=>m[2]===id);
      const chosen=matches[peers.indexOf(single)];
      if(!chosen||peers.length!==matches.length)return;
      return {selection:makeSelection(body,chosen.index!,chosen.index!+chosen[0].length),label:chosen[1]||'附件',range:range.cloneRange()};
    }
    if(single instanceof HTMLElement && single.dataset.noteLink){
      const selected=linkPassage(editor,body,single);
      if(selected)return selected;
    }
  }
  const controls = fragment.querySelectorAll('[contenteditable="false"]');
  let label: string;
  if (controls.length) {
    controls.forEach(node => node.remove());
    fragment.querySelectorAll('br').forEach(node => node.replaceWith('\n'));
    fragment.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6').forEach(node => { if (node.nextSibling) node.after('\n'); });
    label = fragment.textContent ?? '';
  } else {
    label = editor.ownerDocument.getSelection()?.toString() ?? range.toString();
  }
  const selected = significant(label);
  const chosen = noteImages(fragment);
  const pictures = chosen.length ? indexedImages(editor,seed).filter(({image})=>range.intersectsNode(image)) : [];
  if (pictures.length !== chosen.length || pictures.some(({image,start,end},i)=>
    image.dataset.noteImage !== chosen[i].dataset.noteImage || !Number.isInteger(start) ||
    !Number.isInteger(end) || !body.slice(start,end).endsWith('(attachment:'+image.dataset.noteImage+')'))) return;
  if (!selected) {
    if (!pictures.length) return;
    const start = pictures[0].start, end = pictures.at(-1)!.end;
    if (body.slice(start,end).replace(/!\[[^\]\n]*\]\(attachment:[\w-]+\)/gu,'').trim()) return;
    return { selection: makeSelection(body,start,end), range: range.cloneRange(), label: pictures.length === 1 ? '图片 · '+(chosen[0].alt || '笔记插图') : pictures.length+' 张图片', pictures:true };
  }
  const prefix = document.createRange();
  prefix.selectNodeContents(editor); prefix.setEnd(range.startContainer, range.startOffset);
  const before = prefix.cloneContents();
  if (!hasNoteContent(before)) {
    const suffix = document.createRange();
    suffix.selectNodeContents(editor); suffix.setStart(range.endContainer, range.endOffset);
    if (!hasNoteContent(suffix.cloneContents())) {
      // Lists, table separators and Markdown delimiters have no corresponding
      // visible glyph. A whole editor selection owns the whole saved body.
      return { selection: makeSelection(body, 0, body.length), range: range.cloneRange(), label };
    }
  }
  before.querySelectorAll('[contenteditable="false"]').forEach(node => node.remove());
  const offset = significant(before.textContent ?? '').length;
  const glyphs = sourceGlyphs(seed, body);
  let start: number, end: number;
  if (glyphs.slice(offset, offset+selected.length).map(glyph=>glyph.char).join('') === selected) {
    start = glyphs[offset].start; end = glyphs[offset+selected.length-1].end;
  } else {
    start = body.indexOf(label);
    if (start < 0 || body.indexOf(label,start+1) >= 0) return;
    end = start + label.length;
  }
  if (pictures.length) {
    start = Math.min(start,pictures[0].start);
    end = Math.max(end,pictures.at(-1)!.end);
  }
  return { selection: makeSelection(body,start,end), range: range.cloneRange(), label };
}

export function resolveNoteRange(editor: HTMLElement, seed: HTMLElement, body: string, selection: NoteSelection): Range | undefined {
  const offset = locateSelection(body, selection);
  if (offset === undefined) return;
  if (selection.quote.startsWith('![') && !selection.quote.replace(/!\[[^\]\n]*\]\(attachment:[\w-]+\)/gu,'').trim()) {
    const pictures = indexedImages(editor,seed).filter(({start,end})=>start>=offset && end<=offset+selection.quote.length);
    if (!pictures.length) return;
    const range = document.createRange();
    range.setStartBefore(pictures[0].image);
    range.setEndAfter(pictures.at(-1)!.image);
    return range;
  }
  const glyphs = sourceGlyphs(seed, body);
  const start = glyphs.findIndex(glyph => glyph.end > offset);
  const after = glyphs.findIndex(glyph => glyph.start >= offset + selection.quote.length);
  const end = (after < 0 ? glyphs.length : after) - 1;
  if (start < 0 || end < start) return;
  const range = document.createRange();
  let index = 0;
  for (const node of editorTexts(editor)) {
    for (let i = 0; i < node.length; i++) {
      if (!significant(node.data[i])) continue;
      if (glyphs[index]?.char !== node.data[i]) return;
      if (index === start) range.setStart(node,i);
      if (index === end) { range.setEnd(node,i+1); return range; }
      index++;
    }
  }
}

// Resolve a live caret into the Markdown backing the editor. Keep the side of
// an inline mark that Chromium chose and verify the glyphs before the drop.
export function noteCaretOffset(editor: HTMLElement, seed: HTMLElement, body:string, point:Range) {
  if (!editor.contains(point.startContainer)) return;
  if (!body) return 0;
  const text = point.startContainer;
  if (text === editor && point.startOffset === editor.childNodes.length) return body.length;
  if (text === editor && point.startOffset === 0) return 0;
  const prefix = document.createRange();
  prefix.selectNodeContents(editor);
  prefix.setEnd(text, point.startOffset);
  const fragment=prefix.cloneContents();
  fragment.querySelectorAll('[contenteditable=false]').forEach(el=>el.remove());
  const chars=significant(fragment.textContent ?? '');
  const glyphs=sourceGlyphs(seed,body);
  if (chars.length > glyphs.length || !chars.endsWith(glyphs.slice(Math.max(0,chars.length-16),chars.length).map(g=>g.char).join(''))) return;
  const prev=glyphs[chars.length-1], next=glyphs[chars.length];
  if (text instanceof Text) {
    const left=text.data.slice(0,point.startOffset);
    const right=text.data.slice(point.startOffset);
    if (next && significant(right) && significant(right)[0]===next.char) {
      const ws=right.length-right.trimStart().length;
      if (!ws || body.slice(next.start-ws,next.start)===right.slice(0,ws)) return next.start-ws;
    }
    if (prev && significant(left) && significant(left).at(-1)===prev.char) {
      const ws=left.length-left.trimEnd().length;
      if (!ws || body.slice(prev.end,prev.end+ws)===left.slice(-ws)) return prev.end+ws;
    }
  }
  return next?.start ?? prev?.end;
}
