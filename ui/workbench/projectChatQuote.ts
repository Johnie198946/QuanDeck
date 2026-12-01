import type { ChatQuoteSource, ProjectChatQuote } from '../../src/data/projectChatRecords';
export type { ChatQuoteSource, ProjectChatQuote } from '../../src/data/projectChatRecords';

export const quoteSourceLabel:Record<ChatQuoteSource,string>={
  analysis:'项目分析', assistant:'助手回复', user:'你的消息',
};

// The desktop question receiver accepts at most 6,000 UTF-16 code units per passage.
export const quoteLimit=6000;
export function readQuoteDraft(key:string):ProjectChatQuote|undefined {
  try {
    const q=JSON.parse(sessionStorage.getItem(key) || 'null');
    if(q && typeof q.text==='string' && q.text.trim() && q.text.length<=quoteLimit &&
       Object.prototype.hasOwnProperty.call(quoteSourceLabel,q.source) && typeof q.sourceId==='string' &&
       Number.isInteger(q.offset) && typeof q.before==='string' && typeof q.after==='string')return q;
  } catch { /* This draft has no saved quotation. */ }
}

export function quotedPassageAnswer(quote:ProjectChatQuote,question:string) {
  // Surrounding text is captured from the same visible paragraph(s) the user
  // selected. This also works for old messages and identical phrases elsewhere.
  const excerpt=(quote.before+quote.text+quote.after).trim();
  const sentence=excerpt || quote.text;
  const time=/何时|什么时候|哪天|几[年月日周天点]|日期|截止|用时|多久|多长时间/u.test(question);
  const quantity=/多少|数量|几[个人项场份]/u.test(question);
  const hasTime=/(?:[\d零一二两三四五六七八九十百半]+\s*(?:[年月日号周天点时分]|个?月)|今天|明天|周[一二三四五六日天末]|下周|本周)/u.test(sentence);
  const hasNumber=/[\d零一二两三四五六七八九十百]+\s*(?:个|人|项|场|份|名|次|组|条|周|天|日|年|月|本|万元?|元|%)/u.test(sentence);
  const missing=time&&!hasTime?'引用所在段落没有写明具体时间。':quantity&&!hasNumber?'引用所在段落没有给出具体数量。':'';
  return [missing,quoteSourceLabel[quote.source]+'中，这段文字的原文是：',sentence.split('\n').map(s=>'> '+s).join('\n')].filter(Boolean).join('\n\n');
}
