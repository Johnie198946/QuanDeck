/// <reference lib="es2022.intl" />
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

export function previewTitle(title:string) {
  return cardText(title,20);
}
