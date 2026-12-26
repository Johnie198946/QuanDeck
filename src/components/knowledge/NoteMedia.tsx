import {useEffect,useRef,useState,type ClipboardEvent,type RefObject} from 'react';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import {pasteQuestion,questionCaption,type NotePaste,type TurnMedia} from '../../data/notePaste';
import {normalFileLimit} from '../../data/outputFiles';
import type {OutputAttachment} from '../../data/types';
import {PhotoDialog} from '../discussion/VisualMedia';
import {Icon} from '../ui/Icon';
import {acceptNotePaste} from './notePaste';
import {copyNoteImage} from './noteClipboard';
import {DeferredNoteImage,isPreviewableNotePicture} from './NoteThumbnail';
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
    <img src={url||undefined} alt={file.name} onError={()=>fail(true)}/>;
}

export function NoteImage({noteId,file}:{noteId:string;file:OutputAttachment|File}){
  const ref=useRef<HTMLSpanElement>(null);
  const [url,open]=useState('');
  const [notice,show]=useState('');
  useEffect(()=>{
    if(!notice)return;
    const timer=window.setTimeout(()=>show(''),1800);
    return ()=>window.clearTimeout(timer);
  },[notice]);
  const picture=()=>ref.current?.querySelector('img');
  async function copy(){
    try{
      const image=picture();
      if(!image?.src)throw Error('请等图片加载后再复制。');
      await copyNoteImage(image);show('图片已复制');
    }catch(error){show(error instanceof Error?error.message:'图片复制失败')}
  }
  return <span className="qn-media-image" ref={ref} onClick={e=>e.stopPropagation()}
    onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='c'){e.preventDefault();void copy()}}}>
    <button type="button" className="qn-media-open" aria-label={'放大图片 '+file.name}
      onClick={()=>open(picture()?.src||'')}>
      {'id' in file?<DeferredNoteImage noteId={noteId} file={file} alt={file.name}/>:<LocalImage file={file}/>}
    </button>
    <button type="button" aria-label="复制图片" title="复制图片" className="qn-media-copy" onClick={()=>void copy()}><Icon name="copy" size={15}/></button>
    {notice&&<span role="status">{notice}</span>}
    {url&&<PhotoDialog url={url} alt={file.name} onClose={()=>open('')}/>}
  </span>;
}

export function NoteMessageMedia({note,media}:{note:PictureOwner;media?:TurnMedia}){
  if(!media)return null;
  return <span className="qn-message-media">
    {media.links?.map(({url,label},i)=><SharedLinkCard key={url+i} href={url} label={label}/>)}
    {media.imageIds?.map(id=>{
      const file=note.attachments.find(f=>f.id===id);
      return file&&isPreviewableNotePicture(file)?<NoteImage noteId={note.id} key={id} file={file}/>:<span key={id}>原图已移除</span>;
    })}
  </span>;
}
export {questionCaption};

const blank:NotePaste={links:[],images:[]};
export function useNotePaste(field:RefObject<HTMLTextAreaElement|null>,warn:(text:string)=>void){
  const [draft,write]=useState(blank);
  const has=!!(draft.images.length||draft.links.length);
  const focus=()=>field.current?.focus({preventScroll:true});
  function paste(event:ClipboardEvent<HTMLTextAreaElement>){
    const target=event.currentTarget;
    acceptNotePaste(event,({images,links,text})=>{
      if(!target.isConnected)return;
      if(images.some(f=>!f.size||f.size>normalFileLimit))throw Error('每张图片需在 25 MB 以内。');
      if(text&&target.maxLength>=0&&target.value.length+text.length-(target.selectionEnd-target.selectionStart)>target.maxLength)
        throw Error('文字过长，请分段粘贴。');
      if(text&&(document.activeElement!==target||!document.execCommand('insertText',false,text)))
        throw Error('请在当前输入框里重新粘贴。');
      write(current=>({images:[...current.images,...images],links:[...current.links,...links.filter(link=>!current.links.some(l=>l.url===link.url))]}));
    },warn);
  }
  const remove=(label:string,run:()=>void)=><button type="button" className="qn-paste-remove" aria-label={label}
    title={label} onClick={()=>{run();focus()}}><Icon name="close" size={13}/></button>;
  const tray=has&&<div className="qn-paste-tray" role="group" aria-label="待发送的图片和链接">
    {draft.links.map(link=><div key={link.url}><SharedLinkCard href={link.url} label={link.label} compact/>
      {remove('移除链接',()=>write(v=>({...v,links:v.links.filter(l=>l!==link)})))}</div>)}
    {draft.images.map((image,i)=><div key={i} className="qn-paste-thumb"><LocalImage file={image}/>
      {remove('移除图片 '+(i+1),()=>write(v=>({...v,images:v.images.filter(f=>f!==image)})))}</div>)}
  </div>;
  // A late acknowledgement must not clear images pasted into the next draft.
  const clear=()=>write(v=>v===draft?blank:{
    images:v.images.filter(f=>!draft.images.includes(f)),links:v.links.filter(l=>!draft.links.includes(l)),
  });
  const question=(text:string)=>pasteQuestion(text,draft.links,draft.images.length);
  return {has,draft:has?draft:undefined,tray,paste,clear,question};
}
