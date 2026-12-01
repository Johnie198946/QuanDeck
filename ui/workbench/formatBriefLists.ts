/** Break inline enumerations without rewriting the stored brief or Markdown list syntax. */
export function formatBriefLists(text:string) {
  let fence='';
  return text.split('\n').map(line=>{
    const delimiter=line.match(/^\s*(`{3,}|~{3,})/u)?.[1];
    if(delimiter) {
      if(!fence)fence=delimiter;
      else if(delimiter[0]===fence[0] && delimiter.length>=fence.length)fence='';
      return line;
    }
    if(fence || /^\s*[-+*>]/u.test(line))return line;
    const markers=[...line.matchAll(/(?:^|[\s：:；;。])([①-⑳㉑-㉟]|[（(]\d{1,2}[）)]|\d{1,2}、|\d{1,2}\.\s)(?=\s*\S)/gu)]
      .filter(match=>{
        const start=match.index+match[0].indexOf(match[1]);
        return line.slice(0,start).split('`').length%2===1;
      });
    if(markers.length<2)return line;
    let start=0;
    const parts:string[]=[];
    for(const marker of markers) {
      const position=marker.index+marker[0].indexOf(marker[1]);
      const previous=line.slice(start,position).trimEnd();
      if(previous)parts.push(previous);
      start=position;
    }
    parts.push(line.slice(start));
    return parts.join('\n\n');
  }).join('\n');
}
