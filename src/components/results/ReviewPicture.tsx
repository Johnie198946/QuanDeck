import { blobFromBytes } from '../../data/blobFromBytes';
import { LoadingState } from '../ui/LoadingState';
import { useEffect, useState } from 'react';
import { readOutputBlob, readOutputPreview } from '../../data/outputFiles';
import { KNOWLEDGE_FILES } from '../../data/knowledgeNotes';
import type { OutputAttachment } from '../../data/types';
import { desktopHost } from '../../integration/desktop';
import { VisualPhoto } from '../discussion/VisualMedia';

export interface ReviewPictureSource {
  projectId:string;
  taskId:string;
  itemId?:string;
  outputId?:string;
  noteId?:string;
  noteFileId?:string;
  file?:OutputAttachment;
  hash?:string;
}

async function readPicture(source:ReviewPictureSource) {
  const { projectId, taskId, itemId, outputId, noteId, noteFileId, file, hash } = source;
  const host = desktopHost();
  async function taskCopy() {
    if (!file) throw Error('原要求里的配图未能读取。');
    if (outputId || host?.previewTaskAttachment) {
      const data = outputId ? await readOutputPreview(projectId,outputId,file)
        : await host!.previewTaskAttachment!(projectId,taskId,file.id,itemId);
      if (data.kind !== 'image') throw Error('文件无法作为图片读取。');
      return blobFromBytes(data.bytes, data.mime);
    }
    return readOutputBlob(projectId,file.id);
  }
  let blob:Blob;
  if (noteId && noteFileId) {
    try {
      blob = host?.readKnowledgeImage
        ? blobFromBytes(await host.readKnowledgeImage(noteId,noteFileId))
        : await readOutputBlob(KNOWLEDGE_FILES,noteFileId);
    } catch { blob = await taskCopy(); }
  } else {
    blob = await taskCopy();
  }
  if (hash) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));
    if (Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('') !== hash.toLowerCase()) {
      throw Error('文件内容与本次提交的记录不一致。');
    }
  }
  return blob;
}

/** Confirm the stored bytes actually decode before making them available for acceptance. */
export function ReviewPicture({source, name, readKey = '', onRead}:{source:ReviewPictureSource;name:string;readKey?:string;onRead?:(key:string,readable:boolean)=>void}) {
  const [url,setUrl] = useState(''), [error,setError] = useState(''), [attempt,setAttempt] = useState(0);
  const {projectId,taskId,itemId,outputId,noteId,noteFileId,file,hash} = source;
  useEffect(()=>{
    let active = true, objectUrl = '';
    setUrl(''); setError('');
    onRead?.(readKey,false);
    async function load() {
      const blob = await readPicture({projectId,taskId,itemId,outputId,noteId,noteFileId,file,hash});
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      const decoded = new Image();
      decoded.src = objectUrl;
      await decoded.decode();
      if (!decoded.naturalWidth || !decoded.naturalHeight) throw Error('无法读取画面。');
      if (active) { setUrl(objectUrl); onRead?.(readKey,true); }
    }
    void load().catch(cause=>{
      if (active) setError(cause instanceof Error && /文件内容|原要求/.test(cause.message) ? cause.message : '图片暂时无法读取。');
    });
    return ()=>{ active=false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  },[projectId,taskId,itemId,outputId,noteId,noteFileId,file?.id,file?.size,hash,attempt,readKey,onRead]);
  if (url) return <VisualPhoto localUrl={url} alt={name}/>;
  return !error ? <LoadingState>正在读取图片</LoadingState> : <div className="qr-picture-status" role="alert"><span>{error}</span><button type="button" className="qd-link" onClick={()=>setAttempt(value=>value+1)}>重试读取</button></div>;
}
