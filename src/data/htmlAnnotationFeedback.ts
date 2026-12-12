export interface HtmlDocumentIdentity {
  name: string;
  path?: string;
  runId?: string;
  artifactId?: string;
  /** SHA-256 of the source HTML, before passive preview sanitization. */
  version: string;
}
export interface HtmlPoint {
  /** childNodes indexes relative to the sanitized document body. */
  path: number[];
  offset: number;
}
export interface HtmlAnnotation {
  id: string;
  document: HtmlDocumentIdentity;
  quote: string;
  comment: string;
  section?: string;
  start: HtmlPoint;
  end: HtmlPoint;
  /** UTF-16 offsets into the passive body text, excluding document chrome. */
  startOffset: number;
  endOffset: number;
}

const heading='HTML 选段批注（位置基于本版文档正文，偏移单位为 UTF-16）';
export function htmlAnnotationFeedback(marks:readonly HtmlAnnotation[]|undefined) {
  if(!marks?.length)return '';
  return heading+'\n'+JSON.stringify(marks.map(({id,...mark})=>mark));
}

/** The Agent receives the complete range. Conversation history shows the same quotes as the composer. */
export function readableHtmlFeedback(text:string) {
  const at=text.lastIndexOf(heading+'\n');
  if(at<0 || at && !text.slice(0,at).endsWith('\n'))return text;
  try {
    const marks:unknown=JSON.parse(text.slice(at+heading.length+1));
    if(!Array.isArray(marks) || !marks.length || !marks.every(m=>
      typeof m?.quote==='string' && typeof m.comment==='string' && typeof m.document?.name==='string' &&
      typeof m.document.version==='string' && /^[a-f0-9]{64}$/u.test(m.document.version) &&
      Array.isArray(m.start?.path) && Array.isArray(m.end?.path)))return text;
    return [text.slice(0,at).trimEnd(),...marks.map((m,i)=>
      '批注 '+(i+1)+' · '+m.document.name+(m.section?' · '+m.section:'')+'\n「'+m.quote+'」'+(m.comment?'\n'+m.comment:''))].filter(Boolean).join('\n\n');
  } catch{return text;}
}
