import {useEffect,useRef,useState,type ClipboardEvent,type DragEvent,type RefObject} from 'react';
import {desktopHost} from '../../integration/desktop';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import {pasteQuestion,questionCaption,type NotePaste,type TurnMedia} from '../../data/notePaste';
import {checkPhotoSet,photoAccept,photoLimit} from '../../data/photoUpload';
import type {OutputAttachment} from '../../data/types';
import {PhotoDialog} from '../discussion/VisualMedia';
import {Icon} from '../ui/Icon';
import {acceptNotePaste} from './notePaste';
import {copyNoteImage} from './noteClipboard';
import {acquireNotePicture,DeferredNoteImage,isPreviewableNotePicture} from './NoteThumbnail';
import {SharedLinkCard} from './SharedLinkCard';
import './note-media.css';

export type PictureOwner=Pick<KnowledgeNote,'id'|'attachments'>&{draftImages?:ReadonlyMap<string,File>};

function LocalImage({file}:{file:File}){
  const [url,show]=useState('');
  const [failed,fail]=useState(false);
  useEffect(()=>{
    const src=URL.createObjectURL(file);show(src);fail(false);
    return ()=>URL.revokeObjectURL(src);
  },[file]);
  return failed?<span className="qn-local-filename" title={file.name}><Icon name="picture" size={20}/><span>{file.name}</span></span>:
    <img src={url||undefined} loading="lazy" decoding="async" alt={file.name} onError={()=>fail(true)}/>;
}

export function NoteImage({noteId,file,thumbnail=false}:{noteId:string;file:OutputAttachment|File;thumbnail?:boolean}){
  const ref=useRef<HTMLSpanElement>(null);
  const [url,open]=useState<string>();
  const [detail,setDetail]=useState('');
  const [notice,show]=useState('');
  const compact=thumbnail&&'id' in file&&desktopHost()?.readKnowledgePicturePreview?file:undefined;
  useEffect(()=>{
    if(url===undefined||!compact)return;
    // Show the available thumbnail immediately, then upgrade the open dialog.
    const handle=acquireNotePicture(noteId,compact);
    let active=true;
    void handle.url.then(src=>{if(active)setDetail(src)},()=>{
      if(active&&!url){open(undefined);show('无法读取这张图片，请重试。')}
    });
    return ()=>{active=false;handle.release()};
  },[url,noteId,compact?.id,compact?.type,compact?.size,compact?.sha256]);
  useEffect(()=>{
    if(!notice)return;
    const timer=window.setTimeout(()=>show(''),1800);
    return ()=>window.clearTimeout(timer);
  },[notice]);
  const picture=()=>ref.current?.querySelector('img');
  async function copy(){
    const original=compact&&acquireNotePicture(noteId,compact);
    try{
      const image=original?await original.url:picture();
      if(!image)throw Error('请等图片加载后再复制。');
      await copyNoteImage(image);show('图片已复制');
    }catch(error){show(error instanceof Error?error.message:'图片复制失败')}
    finally{original?.release()}
  }
  return <span className="qn-media-image" ref={ref} onClick={e=>e.stopPropagation()}
    onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='c'){e.preventDefault();void copy()}}}>
    <button type="button" className="qn-media-open" aria-label={'放大图片 '+file.name}
      onClick={()=>{const src=picture()?.getAttribute('src');if(src||compact)open(src||'')}}>
      {'id' in file?<DeferredNoteImage noteId={noteId} file={file} alt={file.name} thumbnail={!!compact}/>:<LocalImage file={file}/>}
    </button>
    <button type="button" aria-label="复制图片" title="复制图片" className="qn-media-copy" onClick={()=>void copy()}><Icon name="copy" size={15}/></button>
    {notice&&<span role="status">{notice}</span>}
    {url!==undefined&&<PhotoDialog url={detail||url} alt={file.name} onClose={()=>{open(undefined);setDetail('')}}/>}
  </span>;
}

export function NoteMessageMedia({note,media,first=1}:{note:PictureOwner;media?:TurnMedia;first?:number}){
  if(!media)return null;
  return <span className="qn-message-media" data-photos={media.photoBrief||undefined}>
    {media.links?.map(({url,label},i)=><SharedLinkCard key={url+i} href={url} label={label}/>)}
    {media.imageIds?.map((id,i)=>{
      const file=note.attachments.find(f=>f.id===id);
      if(!file||!isPreviewableNotePicture(file))return <span key={id}>原图已移除</span>;
      const image=<NoteImage noteId={note.id} key={id} file={file} thumbnail={!!media.photoBrief}/>;
      return media.photoBrief?<span className="qn-numbered" key={id}>{image}<small>图 {first+i}</small></span>:image;
    })}
  </span>;
}
export {questionCaption};

const blank:NotePaste={links:[],images:[]};
export function useNotePaste(field:RefObject<HTMLTextAreaElement|null>,warn:(text:string)=>void,locked=false){
  const [draft,write]=useState(blank);
  const chooser=useRef<HTMLInputElement>(null);
  const [dragging,drag]=useState(false);
  const has=!!(draft.images.length||draft.links.length);
  const focus=()=>field.current?.focus({preventScroll:true});
  function addImages(files:FileList|File[]){
    if(locked||!files.length)return;
    try{
      const images=Array.from(files,file=>{
        const apple=!file.type&&file.name.match(/\.(hei[cf])$/iu)?.[1];
        return apple?new File([file],file.name,{type:'image/'+apple.toLowerCase(),lastModified:file.lastModified}):file;
      });
      checkPhotoSet([...draft.images,...images]);
      write(current=>({...current,images:[...current.images,...images]}));
      focus();
    }catch(e){warn(e instanceof Error?e.message:'照片未添加，请重试。')}
  }
  const [waiting,setWaiting]=useState(false);
  const active=useRef<AbortController|null>(null);
  const stop=()=>{
    const request=active.current;
    active.current=null;
    request?.abort();
    setWaiting(false);
  };
  useEffect(()=>()=>{active.current?.abort();active.current=null},[]);
  useEffect(()=>{if(locked)stop()},[locked]);
  async function openPhotos(){
    if(locked||active.current)return;
    const pick=desktopHost()?.pickNotePhotos;
    if(!pick){chooser.current?.click();return}
    const id=crypto.randomUUID(),request=new AbortController();
    active.current=request;
    request.signal.addEventListener('abort',()=>{void pick(id,'cancel').catch(()=>{})},{once:true});
    setWaiting(true);
    try{
      const files:File[]=[];
      for(;;){
        const result=await pick(id,files.length?'next':'open');
        if(request.signal.aborted||!result)return;
        files.push(new File([result.bytes],result.name,{type:result.type}));
        if(!result.remaining)break;
        if(draft.images.length+files.length+result.remaining>photoLimit)
          throw Error('一次最多添加 '+photoLimit+' 张照片，请分批选择。');
      }
      addImages(files);
    }catch(error){
      if(!request.signal.aborted){
        request.abort();
        warn(error instanceof Error?error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''):'照片未添加，请重试或从访达拖入。');
      }
    }finally{
      if(active.current===request){active.current=null;setWaiting(false);focus()}
    }
  }
  const photoInput=<input hidden ref={chooser} type="file" accept={photoAccept} multiple aria-label="选择照片文件" disabled={locked}
    onChange={e=>{const input=e.currentTarget;if(input.files)addImages(input.files);input.value=''}}/>;
  const uploadButton=<button type="button" className="qn-upload" aria-label="上传照片" title={'上传照片，可多选或拖入，最多 '+photoLimit+' 张'} onClick={openPhotos} disabled={locked||waiting}>
      <Icon name="picture" size={17}/><span>照片</span>
    </button>;
  const drop={
    'data-photo-drop':dragging||undefined,
    onDragOver:(event:DragEvent<HTMLElement>)=>{
      if(!event.dataTransfer.types.includes('Files'))return;
      event.preventDefault();event.stopPropagation();
      event.dataTransfer.dropEffect=locked?'none':'copy';drag(!locked);
    },
    onDragLeave:(event:DragEvent<HTMLElement>)=>{
      if(!event.currentTarget.contains(event.relatedTarget as Node|null))drag(false);
    },
    onDrop:(event:DragEvent<HTMLElement>)=>{
      drag(false);
      if(!event.dataTransfer.files.length)return;
      event.preventDefault();event.stopPropagation();stop();addImages(event.dataTransfer.files);
    },
  };
  function paste(event:ClipboardEvent<HTMLTextAreaElement>){
    const target=event.currentTarget;
    acceptNotePaste(event,({images,links,text})=>{
      if(!target.isConnected)return;
      if(images.length){checkPhotoSet([...draft.images,...images]);stop()}
      if(text&&target.maxLength>=0&&target.value.length+text.length-(target.selectionEnd-target.selectionStart)>target.maxLength)
        throw Error('文字过长，请分段粘贴。');
      if(text&&(document.activeElement!==target||!document.execCommand('insertText',false,text)))
        throw Error('请在当前输入框里重新粘贴。');
      write(current=>({images:[...current.images,...images],links:[...current.links,...links.filter(link=>!current.links.some(l=>l.url===link.url))]}));
    },warn);
  }
  const remove=(label:string,run:()=>void)=><button type="button" className="qn-paste-remove" aria-label={label} disabled={locked}
    title={label} onClick={()=>{run();focus()}}><Icon name="close" size={13}/></button>;
  const tray=(waiting||has)&&<div className="qn-paste-tray" role="group" aria-label="待发送的图片和链接">
    {waiting&&<div className="qn-photo-wait"><span role="status">正在选择照片，也可从访达拖入</span>
      <button type="button" className="qn-upload" onClick={()=>{stop();focus()}}>停止等待</button></div>}
    {draft.links.map(link=><div key={link.url}><SharedLinkCard href={link.url} label={link.label} compact/>
      {remove('移除链接',()=>write(v=>({...v,links:v.links.filter(l=>l!==link)})))}</div>)}
    {draft.images.map((image,i)=><div key={i} className="qn-paste-thumb qn-numbered" title={image.name}>
      <NoteImage noteId="" file={image}/><small>图 {i+1}</small>
      {remove('移除图片 '+(i+1),()=>write(v=>({...v,images:v.images.filter((_,j)=>j!==i)})))}</div>)}
  </div>;
  // A late acknowledgement must not clear images pasted into the next draft.
  const clear=()=>write(v=>v===draft?blank:{
    images:v.images.filter(f=>!draft.images.includes(f)),links:v.links.filter(l=>!draft.links.includes(l)),
  });
  const question=(text:string)=>pasteQuestion(text,draft.links,draft.images.length);
  return {has,draft:has?draft:undefined,tray,paste,clear,question,photoInput,upload:<>{photoInput}{uploadButton}</>,openPhotos,drop};
}
