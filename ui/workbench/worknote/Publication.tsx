import {useState,useEffect,useMemo} from 'react';
import {createPortal} from 'react-dom';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {currentApproval,currentProduction} from '../../../src/data/workProduction';
import {ProductionPreview,type ProductionReview} from './ProductionPreview';
import {readPaper} from '../../../src/data/workPaper';
import {workPublication} from '../../../src/data/workPublication';
import {collectImages} from '../../../src/data/exportImages';
import {picturesIn} from '../../../src/data/publicationBlocks';
import {exportStudio} from '../../../src/data/studioExport';
import {desktopHost} from '../../../src/integration/desktop';
import {saveProjectDocument} from '../../../src/integration/projectDocuments';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {I} from './common';
import {publicationFrameHtml} from '../../../src/components/runtime/sanitizeHtmlDocument';
import './publication.css';

// The preview and the file share the same saved snapshot. No script, account
// configuration or notes referenced only in the prompt appear in the output.
export function Publication({note,project,close,review}:{note:KnowledgeNote;project?:string;close:()=>void;review?:ProductionReview}){
 const approval=currentApproval(note),managed=currentProduction(note.studio?.work);
 const stable=useMemo(()=>approval?{...note,updatedAt:approval.at}:note,[note,approval]);
 const [notice,notify]=useState(''),[issue,fail]=useState(''),[busy,saving]=useState(false);
 async function save(format:'md'|'html',text:string){
   if(busy)return;
   saving(true);fail('');notify('');
   try{
     const path=await saveProjectDocument({title:note.title||'笔记',format,text,projectId:note.studio?.work?.owner?.project});
     if(path)notify('已保存到 '+path);
   }catch(error){fail(error instanceof Error?error.message:'保存失败。');}
   finally{saving(false);}
 }
 const urls=useMemo(()=>picturesIn(readPaper(note).blocks),[note]);
 const [images,setImages]=useState<Map<string,string>>(),[narrow,setNarrow]=useState(false);
 useEffect(()=>{
   const load=desktopHost()?.travelPicture,handle=new AbortController();
   setImages(undefined);
   if(load)void collectImages(urls,{signal:handle.signal,count:24,limit:managed?14_000_000:22_000_000,read:load,full:true})
     .then(map=>{if(!handle.signal.aborted)setImages(map)});
   else setImages(new Map());
   return ()=>handle.abort();
 },[urls]);
 const html=useMemo(()=>managed&&!approval?'':workPublication(stable,{project:approval?.project||project,images}),[stable,images,project,managed,approval]);
 const status=!urls.length?'含正文和图表':!images?'正在读取配图':images.size===urls.length?'已嵌入 '+urls.length+' 张配图':
     '已嵌入 '+images.size+' 张，其余 '+(urls.length-images.size)+' 张需联网';
 if(managed&&approval&&review)return <ProductionPreview note={note} html={html} markdown={exportStudio(stable,'md')}
   ready={managed.brief.format==='md'||!urls.length||!!images} status={status} close={close} review={review}/>;
 return createPortal(<ModalDialog className="qdw-publication" aria-label="成稿预览" onDismiss={close} dismissOnBackdrop>
   <header>
     <strong>成稿预览</strong>
     <span role="status">{status}</span>
     <button type="button" aria-pressed={narrow} onClick={()=>setNarrow(!narrow)}>{narrow?'宽屏':'窄屏'}</button>
     <button type="button" disabled={busy} onClick={()=>void save('md',exportStudio(note,'md'))}>Markdown</button>
     <button type="button" className="exportHTML" disabled={busy} onClick={()=>void save('html',html)}><I n="box" size={15}/>导出 HTML</button>
     <DialogCloseButton label="返回编辑" onClick={close}/>
   </header>
   {(issue||notice)&&<p role={issue?'alert':'status'}>{issue||notice}</p>}
   <div><iframe title="网页成稿" className={narrow?'narrow':''} sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={publicationFrameHtml(html)}/></div>
 </ModalDialog>,document.body);
}
