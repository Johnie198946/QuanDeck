import type {HtmlAnnotation,HtmlPoint} from '../../data/htmlAnnotationFeedback';
export type {HtmlAnnotation,HtmlDocumentIdentity} from '../../data/htmlAnnotationFeedback';
export function standaloneHtml(text: string): string | undefined {
  const fenced = /^\s*`{3}html[ \t]*\r?\n([\s\S]*?)\r?\n`{3}\s*$/i.exec(text);
  if (fenced) return fenced[1];
  return /^\s*(?:<!doctype html\b|<html\b)/i.test(text) ? text : undefined;
}

export async function htmlVersion(html: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

function point(root: Node, node: Node, offset: number): HtmlPoint {
  const path: number[] = [];
  for (let current = node; current !== root; current = current.parentNode!) {
    path.unshift(Array.prototype.indexOf.call(current.parentNode!.childNodes, current));
  }
  return { path, offset };
}

export function selectedHtmlPassage(doc: Document) {
  const selection = doc.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
  const range = selection.getRangeAt(0);
  if (!doc.body.contains(range.commonAncestorContainer)) return;
  const quote = range.toString();
  if (!quote.trim()) return;
  const before = doc.createRange();
  before.selectNodeContents(doc.body);
  before.setEnd(range.startContainer, range.startOffset);
  const startOffset = before.toString().length;
  const headings = Array.from(doc.body.querySelectorAll('h1,h2,h3,h4,h5,h6'));
  const section = headings.reverse().find(heading =>
    heading.contains(range.startContainer) ||
    Boolean(heading.compareDocumentPosition(range.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING)
  )?.textContent?.trim();
  return {
    range: range.cloneRange(),
    passage: { quote, section, startOffset, endOffset: startOffset + quote.length,
      start: point(doc.body, range.startContainer, range.startOffset),
      end: point(doc.body, range.endContainer, range.endOffset) },
  };
}

export function htmlAnnotationRange(doc: Document, mark: HtmlAnnotation) {
  function resolve(point: HtmlPoint) {
    let node: Node | undefined = doc.body;
    for (const index of point.path) node = node?.childNodes[index];
    return node;
  }
  const start = resolve(mark.start), end = resolve(mark.end);
  if (!start || !end) return;
  const range = doc.createRange();
  try {
    range.setStart(start, mark.start.offset);
    range.setEnd(end, mark.end.offset);
  } catch { return; }
  return range.toString() === mark.quote ? range : undefined;
}

export {htmlAnnotationFeedback} from '../../data/htmlAnnotationFeedback';
