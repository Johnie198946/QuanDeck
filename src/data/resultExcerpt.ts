import { parseDiscussionResponse } from './discussionPresentation';
import { readRuntimeSubmission } from './runtimeSubmission';

/** One public body for both the short excerpt and the read-only task preview. */
export function resultContent(text:string) {
  const submission = readRuntimeSubmission(text);
  const reply = parseDiscussionResponse(text);
  const body = submission && 'envelope' in submission && typeof submission.envelope.payload.body === 'string' ? submission.envelope.payload.body : reply.conclusion?.summary ?? (reply.malformed ? reply.content || '回复格式待核对' : text);
  return {body,chart:reply.conclusion?.charts[0]};
}

/** A verbatim opening excerpt, not an inferred summary. Full text remains in the reader. */
export function resultExcerpt(text: string, limit = 140, scope:'opening'|'details'='opening'): string {
  text = resultContent(text).body;
  // A Markdown heading, standalone file link or bold field label often
  // precedes the actual copy. Keep the first substantive paragraph in view.
  const parts = text.replace(/^[ \t]*#{1,6}[ \t]+[^\n]*/gm,'').split(/\n\s*\n/).map(s=>s.trim()).filter(Boolean);
  const start=parts.findIndex(s=>!/^!?\[[^\]\n]*\]\([^\n]*\)$|^[^\n]*\[本机文件\][。.]?$/u.test(s));
  const first=parts[Math.max(0,start)];
  const paragraph=scope==='details'?text:first&&/^(?:\*\*[^*\n]{1,30}\*\*|__[^_\n]{1,30}__)[：:]?$/u.test(first)&&parts[start+1]?
    first+' '+parts[start+1]:first||text;
  const plain = paragraph.replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^[\s>#*-]+/gm, '').replace(/[*`_]/g, '').replace(/\s+/g, ' ').trim();
  return plain.length > limit ? `${plain.slice(0, limit).trimEnd()}…` : plain;
}
