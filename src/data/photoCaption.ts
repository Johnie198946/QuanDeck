import {checkedPhotoPages,photoEvidence,type PhotoPage} from './photoBrief';
import type {StudioTurn} from './travelStudio';
import type {WorkBlock} from './workNote';

export type Caption={number:number;text:string;issue?:string;original:string};

// initialPhotoBody places the evidence BEFORE its attachment. Never guess from
// the previous image or change source order, block IDs, or selection offsets.
export function paperCaptions(blocks:WorkBlock[],turns:StudioTurn[]){
  const pairs=new Map<number,Caption>();
  const pages=new Map<string,PhotoPage>();
  for(const turn of turns){
    for(const p of checkedPhotoPages(turn)??[])pages.set(p.fileId+'/'+p.number,p);
  }
  if(!pages.size)return pairs;
  blocks.forEach((b,i)=>{
    const next=blocks[i+1];
    if(b.type!=='p'||b.code||next?.type!=='p'||next.code)return;
    const label=/^图\s*(\d+)\s+(.+)$/u.exec(b.text);
    if(!label)return;
    const id=/^!\[[^\n]*\]\(attachment:([\w-]+)\)$/u.exec(next.text)?.[1];
    const page=id&&pages.get(id+'/'+Number(label[1]));
    if(!page)return;
    const source=photoEvidence(page).replace(/\s+/gu,' ').replace(/!\[/gu,'！[');
    // Only restore original line breaks or a shortened extract when we can
    // verify the exact generated prefix. The author's edits take precedence.
    const matches=b.text===source||(b.text.endsWith('…')&&source.startsWith(b.text.slice(0,-1)));
    const [,text,issue]=/^(.+?)(?:\s+待核对 · (.+))?$/u.exec(label[2])!;
    pairs.set(i,matches?{number:page.number,text:page.text,issue:page.uncertain,original:photoEvidence(page)}:
      {number:page.number,text,issue,original:b.text});
  });
  return pairs;
}

export function captionParts(text:string){
  const body=text.trim();
  const head=/^([^【|\n]{1,54}?)(?=\s*(?:最近修改[：:]|【[^】\n]{1,36}】|\r?\n))/.exec(body);
  const title=head?.[1].trim()||'';
  const tail=body.slice(title.length).trimStart();
  const modified=/^最近修改[：:]\s*(?:\d{4}年)?\d{1,2}月\d{1,2}日(?:\s*\d{1,2}:\d{2})?/u.exec(tail)?.[0]||'';
  const rest=tail.slice(modified.length).trimStart();
  return {title,modified,rest};
}

// Only turn explicit, consistent rows into cells. Never infer columns from
// a flattened sentence or merge a missing entry into the next row.
export function captionRows(text:string){
  const lines=text.trim().split(/\r?\n/u);
  if(lines.length<2||lines.length>100||lines.some(line=>!line.includes('|')||line.includes('\\|')))return;
  const rows=lines.map(line=>line.trim().replace(/^\||\|$/gu,'').split('|').map(cell=>cell.trim()));
  const width=rows[0].length;
  if(width<2||width>15||rows.some(row=>row.length!==width))return;
  if(rows[1].every(cell=>/^:?-{3,}:?$/u.test(cell)))rows.splice(1,1);
  if(rows.length>1)return rows;
}
