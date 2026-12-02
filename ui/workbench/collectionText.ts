/** Classify the saved structure itself. Body text is never promoted to a section or a quotation by topic. */
export function collectionTextFormat(value:string,fromQuote=false) {
  const text=value.trim();
  if (/^(?:<!doctype\s+html\b|<(?:html|body|article|section|main|div|table|p|h[1-6])\b[^>]*>)/iu.test(text)) return 'HTML';
  if (/^\s*\|?\s*:?-{3,}:?\s*\|\s*:?-{3,}:?(?:\s*\||\s*$)/mu.test(text)) return '表格';
  if (fromQuote || (text.startsWith('==') && text.endsWith('==') && text.length>4)) return '高亮';
  if (/^#{1,6}\s+\S/mu.test(text)) return '章节';
  return '笔记';
}

export function gridRows(value:string) {
  const rows=value.trim().split(/\r?\n/u).filter(row=>row.trim()).map(row=>row.split('\t').map(cell=>cell.trim()));
  if(rows.length<2 || rows[0].length<2 || rows.some(row=>row.length!==rows[0].length)) throw Error('请填写含表头和数据的两行两列表格，每列之间使用 Tab。可直接从表格软件粘贴。');
  const line=(cells:string[])=>'| '+cells.map(cell=>cell.split('\\').join('\\\\').split('|').join('\\|')).join(' | ')+' |';
  return [line(rows[0]),line(rows[0].map(()=>'---')),...rows.slice(1).map(line)].join('\n');
}

export type DraftKind='note'|'section'|'highlight'|'grid'|'html'|'link'|'place'|'file';
export const draftLabels:Record<DraftKind,string>={note:'文本',section:'章节',highlight:'高亮摘录',grid:'表格',html:'HTML',link:'网页链接',place:'地点',file:'上传文件'};
export function formatDraft(kind:DraftKind,title:string,body:string) {
  const text=body.trim();
  if (!text) throw Error('请填写资料内容。');
  if(kind==='section')return '# '+title.trim()+'\n\n'+text;
  if(kind==='highlight')return '=='+text+'==';
  if(kind==='grid')return collectionTextFormat(text)==='表格'?text:gridRows(text);
  if(kind==='html' && collectionTextFormat(text)!=='HTML')throw Error('请填写含 HTML 标签的文档或片段。');
  return text;
}
