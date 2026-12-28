import { LoadingState } from '../../../src/components/ui/LoadingState';
import {useState,useEffect} from 'react';
import {createPortal} from 'react-dom';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {HtmlPreview} from '../../../src/components/runtime/HtmlPreview';
import {desktopHost} from '../../../src/integration/desktop';
import {KNOWLEDGE_FILES} from '../../../src/data/knowledgeNotes';
import {downloadOutputFile,readOutputBlob} from '../../../src/data/outputFiles';
import type {ArchivedCopy} from '../../../src/data/workProduction';
import {escapeText} from '../../../src/data/publicationBlocks';
import {message} from './Projects';

export const markdownProof=(value:string)=>'<html><body><pre style="font:16px/1.85 system-ui;white-space:pre-wrap;max-width:800px;margin:5% auto;padding:24px">'+escapeText(value)+'</pre></body></html>';

// Never render a previous version out of today's note or fetch its images again.
async function loadArchive(noteId:string,archive:ArchivedCopy){
  const {file,format}=archive;
  const host=desktopHost();
  if(host?.previewKnowledgeAttachment){
    const value=await host.previewKnowledgeAttachment(noteId,file.id);
    if(format==='html'&&value.kind==='html')return value.html;
    if(format==='md'&&value.kind==='text'&&value.text.length<100000)return markdownProof(value.text);
    throw Error('预览长度或格式不适用，可下载原文件。');
  }
  const blob=await readOutputBlob(KNOWLEDGE_FILES,file.id);
  if(file.sha256){
    const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    if(Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')!==file.sha256)throw Error('归档文件校验失败。');
  }
  const value=await blob.text();
  return format==='md'?markdownProof(value):value;
}

export function ArchivedPreview({noteId,archive,close}:{noteId:string;archive:ArchivedCopy;close:()=>void}){
  const [html,display]=useState(''),[error,warn]=useState('');
  useEffect(()=>{
    let live=true;
    void loadArchive(noteId,archive).then(value=>{if(live)display(value)},e=>{if(live)warn(message(e))});
    return ()=>{live=false};
  },[noteId,archive]);
  return createPortal(<ModalDialog className="qdw-publication qdw-proof" onDismiss={close} aria-label="归档成品">
    <header><strong>{archive.file.name}</strong><span>归档于 {new Date(archive.at).toLocaleString()}</span>
      <DialogCloseButton label="返回工作笔记" onClick={close}/></header>
    <div className="qdw-proof-content">
      {html?<HtmlPreview staticFigures html={html} name={archive.file.name} artifactId={archive.id}/>:!error&&<LoadingState>正在读取归档文件</LoadingState>}
    </div>
    <footer>{error&&<p role="alert">{error}</p>}<div><button type="button" className="qr-primary-action"
      onClick={()=>void downloadOutputFile(KNOWLEDGE_FILES,archive.file).catch(e=>warn(message(e)))}>下载归档文件</button></div></footer>
  </ModalDialog>,document.body);
}
