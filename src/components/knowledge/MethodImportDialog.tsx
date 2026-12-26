import { InspirationImportView } from '../../../ui/workbench/InspirationImportView';
import {useEffect,useRef,useState} from 'react';
import {desktopHost} from '../../integration/desktop';
import {KNOWLEDGE_FILES,type KnowledgeNote} from '../../data/knowledgeNotes';
import type {InspirationBoard} from '../../data/inspirationCanvas';
import {methodFragment,type MethodInput,type MethodPreview} from '../../data/methodImport';
import {saveOutputFile,removeOutputFile} from '../../data/outputFiles';
import type {OutputAttachment} from '../../data/types';
import {recognitionFileInput,recognitionFileLimit} from '../../data/recognitionFiles';

interface Item { key:string; label:string; file?:File; input?:MethodInput }
interface Result { item:Item; preview?:MethodPreview; error?:string }
const message=(e:unknown)=> e instanceof Error?e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,''):'未能读取这份资料';
export function MethodImportDialog({notes,close,apply}:{notes:KnowledgeNote[];close:()=>void;apply:(board:InspirationBoard)=>Promise<boolean>}) {
  const alive=useRef(true), applying=useRef(false);
  const [tab,setTab]=useState<'note'|'file'|'url'>('file');
  const [find,setFind]=useState(''),[noteIds,setNoteIds]=useState<string[]>([]),[files,setFiles]=useState<File[]>([]),[links,setLinks]=useState('');
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[results,setResults]=useState<Result[]>(),[chosen,choose]=useState<string[]>([]);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  const available=notes.filter(n=>!n.archivedAt),urls=Array.from(new Set(links.split(/\s+/u).filter(Boolean)));
  const selectionCount=noteIds.length+files.length+urls.length;
  function addFiles(next:File[]) {
    if(next.some(f=>f.size>recognitionFileLimit(f))){setError('Excel 最大 256 MB，其他文件最大 25 MB。');return;}
    setFiles(current=>[...current,...next.filter(f=>!current.some(old=>old.name===f.name&&old.size===f.size&&old.lastModified===f.lastModified))]);setError('');
  }
  function toggle(list:string[],key:string) {return list.includes(key)?list.filter(x=>x!==key):[...list,key];}
  async function analyze(){
    const host=desktopHost();
    const items:Item[]=[];
    for(const note of available.filter(n=>noteIds.includes(n.id))) {
      items.push({key:'n'+note.id,label:note.title,input:{kind:'note',id:note.id}});
      for(const f of note.attachments)items.push({key:'a'+note.id+'/'+f.id,label:f.name,input:{kind:'note',id:note.id,fileId:f.id}});
    }
    files.forEach((f,i)=>items.push({key:'f'+i,label:f.name,file:f}));
    try {urls.forEach(raw=>{const url=new URL(raw);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();items.push({key:'u'+url.href,label:url.hostname,input:{kind:'url',url:url.href}});});}
    catch {setError('请输入完整的公开网页地址，每行一个。');return;}
    if(!items.length)return;
    if(!host?.analyzeMethod){setError('请在桌面版连接 Agent 后导入。');return;}
    setError('');setBusy('正在读取资料…');
    const response:Result[]=new Array(items.length);
    let at=0,done=0;
    async function worker(){
      while(at<items.length&&alive.current) {
        const i=at++, item=items[i];
        try {
          const input=item.input ?? await recognitionFileInput(item.file!);
          response[i]={item,preview:await host!.analyzeMethod!(input.kind==='note'&&!input.fileId?input:{...input,intent:'canvas'})};
        }catch(cause){response[i]={item,error:message(cause)};}
        if(alive.current)setBusy('已分析 '+(++done)+' / '+items.length);
      }
    }
    await Promise.all([worker(),worker()]);
    if(alive.current){setResults(response);choose(response.filter(r=>r.preview?.steps.length).map(r=>r.item.key));setBusy('');}
  }
  async function commit(){
    if(!results||applying.current)return;
    applying.current=true;setBusy('正在加入画布…');setError('');
    const stored:OutputAttachment[]=[];
    try {
      const rows=[];
      for(const r of results.filter(r=>chosen.includes(r.item.key)&&r.preview)) {
        const preview=r.preview!;
        const src=preview.source;
        if((src.kind==='note'||src.kind==='noteFile')&&!notes.some(n=>n.id===src.noteId&&n.revision===src.revision))
          throw Error('来源笔记已变化，请返回重新分析。');
        const file=r.item.file&&r.item.file.size<=25*1024*1024?await saveOutputFile(KNOWLEDGE_FILES,r.item.file):undefined;
        if(file)stored.push(file);
        const original=r.item.file&&r.item.file.size>25*1024*1024 ? await desktopHost()?.registerRecognitionFile?.(r.item.file) : undefined;
        rows.push({preview,file,original});
      }
      if(!await apply(methodFragment(rows)))throw Error('画布未保存，可重试。');
      close();
    }catch(cause){
      const cleanup=await Promise.allSettled(stored.map(f=>removeOutputFile(KNOWLEDGE_FILES,f.id)));
      setError(message(cause)+(cleanup.some(r=>r.status==='rejected')?' 部分暂存文件仍需清理。':''));
    }finally{applying.current=false;if(alive.current)setBusy('');}
  }
  return <InspirationImportView
    tab={tab} changeTab={next=>{setTab(next);setError('');}} available={available}
    search={find} changeSearch={setFind} noteIds={noteIds} toggleNote={id=>{setNoteIds(ids=>toggle(ids,id));setError('');}}
    files={files} addFiles={addFiles} removeFile={at=>{setFiles(values=>values.filter((_,i)=>i!==at));setError('');}}
    links={links} changeLinks={value=>{setLinks(value);setError('');}} urlCount={urls.length} count={selectionCount}
    results={results} chosen={chosen} toggleResult={key=>choose(keys=>toggle(keys,key))} busy={busy} error={error}
    close={close} committing={applying.current} back={()=>{setResults(undefined);setError('');}}
    proceed={()=>void(results?commit():analyze())}/>;
}
