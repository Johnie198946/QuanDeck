import type {NoteExpansion} from './knowledgeNotes';

const compact=(text:string)=>text.replace(/\s+/gu,'');
function visible(line:string) {
  if(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*$/.test(line))return '';
  return compact(line.replace(/^\s*(?:#{1,6}|[-*+]|\d+\.)\s+/,'').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
    .replace(/\*\*|__|[|]/g,''));
}

// Old DOM quotes had no separators. Only restore a unique match of complete
// lines from the same note. Never overwrite the stored quotation.
export function recoverCollectionText(text:string,answers:readonly NoteExpansion[]) {
  if(text.length<16 || text.includes('|'))return text;
  const key=compact(text);
  if(key.length<16)return text;
  let match:string|undefined;
  for(const {answer} of answers){
    if(!answer?.includes('|'))continue;
    const lines=answer.split('\n'),parts=lines.map(visible);
    for(let i=0;i<parts.length;i++){
      if(!parts[i] || !key.startsWith(parts[i]))continue;
      let acc='';
      for(let j=i;j<parts.length;j++){
        acc+=parts[j];
        if(!key.startsWith(acc))break;
        if(acc!==key)continue;
        const candidate=lines.slice(i,j+1).join('\n');
        if(!/\|[ :]*-{2,}/.test(candidate))break;
        if(match)return text;
        match=candidate;
        break;
      }
    }
  }
  return match??text;
}

export function collectionSections(text:string) {
  const lines=text.split('\n'),sections:{body:string;departures?:string[][]}[]=[];
  let start=0,fence='';
  for(let i=0;i<lines.length-2;i++){
    const marker=lines[i].trim().match(/^(?:\x60{3,}|~{3,})/)?.[0];
    if(marker){fence=fence===marker?'':fence||marker;continue;}
    if(fence||!/(时段|区间)/.test(lines[i])||!/(发车|出发|班次|时间)/.test(lines[i])||!/\|[ :]*-{2,}/.test(lines[i+1]))continue;
    const cells=(line:string)=>line.trim().replace(/^\||\|$/g,'').split('|').map(x=>x.trim().replace(/\*\*/g,''));
    if(cells(lines[i]).length!==2)continue;
    let end=i+2;
    while(end<lines.length && lines[end].includes('|'))end++;
    const rows=lines.slice(i+2,end).map(cells);
    if(!rows.length||rows.some(row=>row.length!==2||!row[0]||!/\d{1,2}:\d\d/.test(row[1])))continue;
    if(start<i)sections.push({body:lines.slice(start,i).join('\n')});
    sections.push({body:lines.slice(i,end).join('\n'),departures:rows});
    start=end;i=end-1;
  }
  if(start<lines.length)sections.push({body:lines.slice(start).join('\n')});
  return sections;
}
export function collectionTopic(text:string){
  if(/(?:发车|班次|出发时段)/.test(text)&&/\d\d?:\d\d/.test(text))return '时刻表';
  if(/站台|乘车点|上车点/.test(text))return '乘车指南';
  if(/验收|检查清单/.test(text))return '验收与检查';
  if(/报价|预算|成本/.test(text))return '报价与预算';
  if(/\|[ :]*-{2,}/.test(text))return '方案对比';
  if(/待办|下一步|^- \[ \]/m.test(text))return '下一步';
  return '';
}
