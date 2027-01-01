import { cardLabel, cardMarkdown, readableCard, readSentence, type SentenceBlock } from './sentenceCards';

export const headingTags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;
export type Heading = (typeof headingTags)[number];
export type TextStyle = Heading | 'p' | 'blockquote';
export type TextRange = { start: number; end: number };
export type TextChange = TextRange & { body: string };
export const headingName = (tag: Heading) => '一二三四五六'[Number(tag.slice(1)) - 1] + '级标题';
export const headingPrefix = (tag: Heading) => '#'.repeat(Number(tag[1])) + ' ';

export type DocumentSpan = TextRange & { card?: SentenceBlock; code?: boolean; unclosed?: boolean };
const marker = /^( {0,3})(\x60{3,}|~{3,})([^\n]*)$/;
// Only top-level fences inserted by the editor are cards. Do not reinterpret
// examples inside longer fences or silently drop unrecognised code.
export function documentSpans(body: string): DocumentSpan[] {
  const spans: DocumentSpan[] = [];
  let offset = 0,
    plain = 0;
  let fence: { start: number; open: string; card: boolean; content: number } | undefined;
  for (const raw of body.split('\n')) {
    const line = raw.replace(/\r$/, ''),
      end = offset + raw.length,
      match = line.match(marker);
    if (fence) {
      if (match && match[2][0] === fence.open[0] && match[2].length >= fence.open.length && !match[3].trim()) {
        const card = fence.card ? readSentence(body.slice(fence.content, offset)) : undefined;
        spans.push({ start: fence.start, end, ...(card ? { card } : { code: true }) });
        plain = end;
        fence = undefined;
      }
    } else if (match && !(match[2][0] === '\x60' && match[3].includes('\x60'))) {
      if (offset > plain) spans.push({ start: plain, end: offset });
      fence = { start: offset, open: match[2], card: !match[1] && match[3].trim() === 'quandeck', content: end + 1 };
    }
    offset = end + 1;
  }
  if (fence) spans.push({ start: fence.start, end: body.length, code: true, unclosed: true });
  else if (plain < body.length) spans.push({ start: plain, end: body.length });
  return spans;
}
// Keep pasted images and explicit preview cards as atomic rows in the
// plain-text guide editor. Never reinterpret Markdown inside a code fence.
export function editableParts(body: string) {
  const parts: (DocumentSpan & {media?:boolean})[] = [];
  let start = 0;
  for (const span of documentSpans(body)) {
    if (span.card) {
      parts.push({ start, end: span.start }, span);
      start = span.end;
    } else if (!span.code) {
      const media=/^(?:!\[[^\]\n]*\]\(attachment:[\w-]+\)|\[[^\]\n]*\]\(<https?:\/\/[^<>\s]+> "预览卡片"\))[ \t]*$/gimu;
      for (const match of body.slice(span.start,span.end).matchAll(media)) {
        const at=span.start+match.index;
        parts.push({start,end:at},{start:at,end:at+match[0].length,media:true});
        start=at+match[0].length;
      }
    }
  }
  parts.push({ start, end: body.length });
  return parts;
}
function replace(body: string, { start, end }: TextRange, text: string) {
  return body.slice(0, start) + text + body.slice(end);
}
const leading = /^ {0,3}(#{1,6}(?=\s|$)|>)[ \t]*/;
export function textStyle(line: string): TextStyle {
  const prefix = line.match(leading)?.[1];
  return !prefix ? 'p' : prefix === '>' ? 'blockquote' : headingTags[prefix.length - 1];
}
export function lineAt(body: string, at: number) {
  const start = body.slice(0, at).lastIndexOf('\n') + 1,
    stop = body.indexOf('\n', at);
  return { start, end: stop < 0 ? body.length : stop };
}
export function protectRange(body: string, range: TextRange) {
  if (range.start < 0 || range.start > range.end || range.end > body.length) throw Error('正文已变化，请重新选择。');
  if (documentSpans(body).some((s) => (s.code || s.card) && range.start <= s.end && range.end >= s.start))
    throw Error('请在代码或已有卡片之外选择正文。');
  const start = lineAt(body, range.start).start,
    end = lineAt(body, range.end).end;
  if (/^(?: {4}|\t| {0,3}(?:[-*+]\s|\d+[.)]\s|\|))|^[^\n]*\|[^\n]*\|/m.test(body.slice(start, end)))
    throw Error('请在列表或表格以外操作，原格式会保留。');
}

export function styleText(body: string, range: TextRange, style: TextStyle): TextChange {
  const start = lineAt(body, range.start).start;
  const end = lineAt(body, Math.max(range.start, range.end - 1)).end;
  protectRange(body, { start, end });
  const prefix = style === 'p' ? '' : style === 'blockquote' ? '> ' : headingPrefix(style);
  const input = body.slice(start, end);
  const formatted = input
    .split('\n')
    .map((line) => (!line.trim() && input.includes('\n') ? line : prefix + line.replace(leading, '')))
    .join('\n');
  const single = range.start === range.end;
  const shift = single ? Math.max(prefix.length, range.start - start + formatted.length - input.length) : 0;
  return {
    body: replace(body, { start, end }, formatted),
    start: start + shift,
    end: start + (single ? shift : formatted.length),
  };
}
export function insertBlockText(body: string, { start, end }: TextRange, block: string): TextChange {
  if (start === end && end === body.length && documentSpans(body).at(-1)?.unclosed)
    throw Error('请先结束代码段，再添加内容。');
  const a = body.slice(0, start),
    b = body.slice(end);
  const before = a && !a.endsWith('\n\n') ? (a.endsWith('\n') ? '\n' : '\n\n') : '';
  const after = b.startsWith('\n\n') ? '' : b.startsWith('\n') ? '\n' : '\n\n';
  const pos = a.length + before.length + block.length + 2;
  return { body: a + before + block + after + b, start: pos, end: pos };
}
export function putCard(body: string, range: TextRange, card: SentenceBlock, replaceSelection: boolean): TextChange {
  let { start, end } = range;
  if (!replaceSelection) {
    start = end = lineAt(body, end).end;
    const existing = documentSpans(body).find((s) => (s.code || s.card) && end >= s.start && end <= s.end);
    if (existing?.unclosed) throw Error('请先结束代码段，再插入卡片。');
    if (existing) start = end = existing.end;
  } else {
    protectRange(body, range);
    const line = lineAt(body, start);
    if (
      end === line.end &&
      leading.test(body.slice(line.start, start)) &&
      !body.slice(line.start, start).replace(leading, '').trim()
    )
      start = line.start;
  }
  return insertBlockText(body, { start, end }, cardMarkdown(card));
}
export function amendCard(body: string, span: DocumentSpan, card: SentenceBlock | string | undefined) {
  const current = body.slice(span.start, span.end);
  const found = documentSpans(current);
  if (!span.card || found.length !== 1 || !found[0].card || cardMarkdown(found[0].card) !== cardMarkdown(span.card))
    throw Error('卡片位置已改变，请重新打开。');
  return replace(body, span, typeof card === 'object' ? cardMarkdown(card) : (card ?? ''));
}
export function readableDocument(body: string) {
  if (!body.includes('quandeck')) return body;
  return documentSpans(body)
    .map((s) =>
      s.card ? '**' + cardLabel(s.card) + '**\n\n' + readableCard(s.card.fields) : body.slice(s.start, s.end),
    )
    .join('');
}

/** A small, reviewable context from this document only. Prefer saved edits,
 * retain the user's framing (dates and constraints can be absent in a title),
 * and never pass serialized cards, attachment urls or fenced code. */
export function cardDocumentContext(body:string,selection='') {
  const fragments=documentSpans(body).flatMap(span=>{
    if(span.card){
      const fields=span.card.fields;
      const content=fields.design?readableCard({...fields,design:{...fields.design,references:[]},media:undefined}):'';
      return [[fields.text.slice(0,720),content&&'当前内容\n'+content.slice(0,980)].filter(Boolean).join('\n')];
    }
    if(span.code)return [];
    const text=body.slice(span.start,span.end).trim();
    return text&&text!==selection.trim()?[text]:[];
  });
  const plain=fragments.join('\n\n').replace(/!\[[^\]\n]*\]\([^)\n]*\)/g,'').replace(/(?:file|https?|attachment|data|blob):[^\s<>()]+/gi,'').trim();
  if(!plain)return '';
  return plain.length<=2200?plain:plain.slice(0,1150)+'\n…\n'+plain.slice(-990);
}

export const plainNoteBody = (value: string) => readableDocument(value)
  .replace(/(?<=[*~])<!-- -->(?=[*~])/gu, '')
  .replace(/\[([^\]]*)\]\(<(https?:\/\/[^>]+)> "预览卡片"\)/g, '$1（$2）')
  .replace(/(?<!!)\[([^\]]*)\]\(attachment:[^)]+\)/g, '[附件 $1]')
  .replace(/!\[([^\]]*)\]\(attachment:[^)]+\)/g, (_, title: string) => '[图片 ' + title + ']')
  .replace(/\[([^\]]*)\]\(<?(https?:\/\/[^>)]+)>?\)/g, (_, title: string, url: string) => title + '（' + url + '）')
  .replace(/^#{1,6}\s+/gm, '').replace(/\*\*([^*]+)\*\*|\*([^*]+)\*|~~([^~]+)~~/g, (_, b, i, s) => b ?? i ?? s)
  .replace(/\\([\\*`_~[\]])/g, '$1');
