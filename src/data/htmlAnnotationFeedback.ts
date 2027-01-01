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

function annotationLines(json:string, numbered:boolean) {
  try {
    const marks:unknown=JSON.parse(json);
    if(!Array.isArray(marks) || !marks.length || !marks.every(m=>
      typeof m?.quote==='string' && typeof m.comment==='string' && typeof m.document?.name==='string' &&
      (m.section===undefined || typeof m.section==='string') &&
      typeof m.document.version==='string' && /^[a-f0-9]{64}$/u.test(m.document.version) &&
      Array.isArray(m.start?.path) && Array.isArray(m.end?.path)))return;
    return marks.map((m,i)=>(numbered?'批注 '+(i+1)+' · ':'')+
      m.document.name+(m.section?' · '+m.section:'')+'\n「'+m.quote+'」'+(m.comment?'\n'+m.comment:'')).join('\n\n');
  } catch{return;}
}

/** The Agent receives the complete range. Only the display text is shortened. */
export function readableHtmlFeedback(text:string) {
  const at=text.lastIndexOf(heading+'\n');
  if(at<0 || at && text[at-1]!=='\n')return text;
  // A review interleaves manual comments and one compact packet per HTML
  // selection. Preserve the original order and any unrecognized text.
  const lines=text.split('\n');
  const start=lines.indexOf('定位批注');
  if(start>=0) {
    const visible=lines.slice(0,start+1);
    for(let i=start+1;i<lines.length;i++){
      const summary=lines[i]===heading && lines[i+1] ? annotationLines(lines[i+1],false) : undefined;
      visible.push(summary??lines[i]);
      if(summary)i++;
    }
    return visible.join('\n');
  }
  const summary=annotationLines(text.slice(at+heading.length+1),true);
  return summary ? [text.slice(0,at).trimEnd(),summary].filter(Boolean).join('\n\n') : text;
}
