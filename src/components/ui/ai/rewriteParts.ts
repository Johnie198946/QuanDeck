export type RewritePart = {before:string;after:string;edit?:number};
const words=new Intl.Segmenter('zh-CN',{granularity:'word'});
const split=(text:string)=>Array.from(words.segment(text),item=>item.segment);

// Keep whitespace and punctuation verbatim. A Chinese sentence has no required
// spaces between words, and emoji may occupy many UTF-16 code units.
export function rewriteParts(original:string,suggestion:string):RewritePart[] {
  if (original===suggestion) return [{before:original,after:original}];
  if (original.length+suggestion.length>16000) return [{before:original,after:suggestion,edit:0}];
  const a=split(original), b=split(suggestion);
  let start=0, endA=a.length, endB=b.length;
  while(start<endA && start<endB && a[start]===b[start]) start++;
  while(endA>start && endB>start && a[endA-1]===b[endB-1]) {endA--;endB--;}
  const prefix=a.slice(0,start).join('');
  const suffix=a.slice(endA).join('');
  const parts:RewritePart[]=prefix?[{before:prefix,after:prefix}]:[];
  const span=()=>({before:a.slice(start,endA).join(''),after:b.slice(start,endB).join(''),edit:0});
  const width=endB-start+1, height=endA-start+1;
  // Limit both the comparison table and the number of interactive controls.
  if (width===1||height===1||width*height>300000) {
    parts.push(span());
  } else {
    const lengths=new Uint16Array(width*height);
    for (let y=1;y<height;y++) {
      for (let x=1;x<width;x++) {
        const cell=y*width+x;
        lengths[cell]=a[start+y-1]===b[start+x-1]?lengths[cell-width-1]+1:
          Math.max(lengths[cell-width],lengths[cell-1]);
      }
    }
    // Backtrack through common words, then group replacements in reading order.
    const anchors:Array<[number,number]>=[];
    let y=height-1,x=width-1;
    while (x && y) {
      const cell=y*width+x;
      if (a[start+y-1]===b[start+x-1]) anchors.push([start+--y,start+--x]);
      else if (lengths[cell-width]>lengths[cell-1]) y--;
      else x--;
    }
    let i=start,j=start,count=0;
    for (const [left,right] of [...anchors.reverse(),[endA,endB]]) {
      if (i!==left||j!==right) {
        const before=a.slice(i,left).join(''),after=b.slice(j,right).join('');
        const previous=parts.at(-1);
        // A single unchanged space between two replacements belongs to the phrase.
        if (count && previous && /^ +$/.test(previous.before)) {
          parts.pop();
          const phrase=parts[parts.length-1];
          phrase.before+=previous.before+before;
          phrase.after+=previous.after+after;
        } else parts.push({before,after,edit:count++});
      }
      if (left<endA) {
        const word=a[left], last=parts.at(-1);
        if (last && last.edit===undefined) {last.before+=word;last.after+=word;}
        else parts.push({before:word,after:word});
      }
      i=left+1;j=right+1;
    }
    // Don't offer the opening and closing half of a Markdown construct as
    // independent choices. Ordinary edits inside unchanged markup still split.
    const touchesMarkup=count>1 && parts.some(part=>part.edit!==undefined &&
      /[\[\]()<>*_`~|\\]/u.test(part.before+part.after));
    if (count>64||touchesMarkup) parts.splice(prefix?1:0,parts.length,span());
  }
  if (suffix) parts.push({before:suffix,after:suffix});
  return parts;
}

export function reviewedText(parts:RewritePart[], choices:readonly (boolean|undefined)[]) {
  return parts.map(part=>part.edit!==undefined && choices[part.edit] ? part.after : part.before).join('');
}
