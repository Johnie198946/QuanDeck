import type {Citation,Query,Reading} from '../data/chat/catalog';
import {clean,clamp} from '../data/chat/privacy';
import {readWorkspace,searchWords} from '../data/projections/chatRead';
import type {WorkspaceData} from '../data/projections/chatSources';
import type {DesktopHost} from '../integration/desktop';

type Reader=NonNullable<DesktopHost['readWorkspaceFile']>;
const request=(r:Citation,term:string)=>({fileId:r.fileId!,noteId:r.note,projectId:r.note?undefined:r.project,term});
function preview(row:Citation,value:Awaited<ReturnType<Reader>>,term:string,focused:boolean){
  if(!value.text?.trim())return false;
  const plain=clean(value.text),start=term?Math.max(0,plain.toLowerCase().indexOf(term.toLowerCase())-400):0;
  row.excerpt=(start?'…':'')+clamp(plain.slice(start),focused?3600:1600);
  row.status=(value.method||'附件')+(value.partial?' · 部分内容':'');
  return true;
}

/** Only an explicit keyword query against files opens the other attachments in the chosen scope.
 * Non-matches stay in the native reader. Keep the original order even when extraction times vary. */
async function searchContents(data:WorkspaceData,q:Query,reader:Reader,term:string,signal:AbortSignal,stage?: (value:string)=>void){
  const all=readWorkspace(data,{...q,text:'',term:undefined},Number.MAX_SAFE_INTEGER).matches;
  const matches=new Set<string>(),needle=term.toLowerCase();
  let next=0,partial=0,failed=0,completed=0;
  async function worker(){
    while(next<all.length){
      signal.throwIfAborted();
      const file=all[next++];
      const metadata=[file.title,file.excerpt].some(s=>s.toLowerCase().includes(needle));
      if(metadata)matches.add(file.id);
      try{
        const value=await reader({...request(file,term),matchOnly:!metadata});
        if(value.partial)partial++;
        if(!['read','partial','empty'].includes(value.status))failed++;
        if(preview(file,value,term,false)&&file.excerpt.toLowerCase().includes(needle))matches.add(file.id);
      }catch{failed++}
      signal.throwIfAborted();
      completed++;
      if(completed===all.length||completed%5===0)stage?.('已检查 '+completed+' / '+all.length+' 份附件');
    }
  }
  await Promise.all([worker(),worker()]);
  const warnings:string[]=[];
  if(failed)warnings.push(failed+' 份附件没有可读正文，仅检查了文件名和来源。');
  if(partial)warnings.push(partial+' 份附件仅能提供部分内容。');
  return {rows:all.filter(row=>matches.has(row.id)),warnings};
}

export async function expandFiles(data:WorkspaceData,reading:Reading,host:DesktopHost|undefined,signal:AbortSignal,
  limit:number,offset:number,stage?: (value:string)=>void){
  const q=reading.query,focused=!!q.focus?.length;
  const files=reading.matches.filter(r=>r.kind==='file'&&r.fileId);
  const term=q.term?.slice(0,160);
  const search=q.kind==='files'&&term&&!focused&&!/仅文件名|只搜文件名|只查文件名/.test(q.text)&&
    (!reading.total||/正文|内容|里面|文件里|附件里|提到|包含|查找|检索|搜索|文件中|附件中/.test(q.text));
  if(!search&&(!files.length||(!focused&&q.kind!=='files'&&!/附件|文件内容|文件里/.test(q.text))))return;
  const reader=host?.readWorkspaceFile;
  if(!reader){reading.warnings.push('当前可查附件名。请在桌面客户端读取正文。');return}
  if(search&&term){
    const {rows,warnings}=await searchContents(data,q,reader,term,signal,stage);
    reading.warnings.push(...warnings);
    reading.total=rows.length;
    reading.matches=rows.slice(offset,offset+limit);
    reading.summary=rows.length?'文件名、来源或可读正文中匹配到 '+rows.length+' 份附件。':'没有找到匹配的附件。';
    return;
  }
  let failed=0;
  const words=searchWords(q.text);
  for(const file of files.slice(0,5)){
    signal.throwIfAborted();
    const key=term||words.find(w=>!file.title.includes(w))?.slice(0,160)||'';
    try{
      if(!preview(file,await reader(request(file,key)),key,focused))failed++;
    }catch{failed++}
  }
  if(failed)reading.warnings.push(failed+' 份附件没有可读正文，仅显示文件名和来源。');
  if(files.length>5)reading.warnings.push('本轮读取前 5 份附件的正文，可选中其余附件继续问。');
}
