import {taskInputClipboardFiles} from '../../data/taskInput';
import type {ClipboardPaste} from '../../data/notePaste';
import {desktopHost} from '../../integration/desktop';
import {clipboardPictures} from './noteClipboard';
import {isShareCover,readShare,sharedPaste} from './sharedLinks';
import {isPreviewableNotePicture} from './NoteThumbnail';

type ClipboardInput={clipboardData:DataTransfer;preventDefault:()=>void;stopPropagation:()=>void};

const clipboardUrl=(data:DataTransfer)=>data.getData('text/uri-list').split(/\r?\n/).filter(line=>line&&!line.startsWith('#')).join('\n');
export function clipboardShare(data:DataTransfer,files:File[]){
  const html=data.getData('text/html');
  const share=sharedPaste(data.getData('text/plain')||clipboardUrl(data),html);
  if(!share)return;
  // A copied photo can have its own source URL. Only treat a file as a
  // card cover when copied as part of a share, not as a standalone <img>.
  if(files.length&&(files.length!==1||!isShareCover(files[0])||/<img\b/iu.test(html)&&!/<a\b/iu.test(html)))return;
  void readShare(share.url,share.hint,files[0]);
  return {url:share.url,label:share.label};
}

// Capture DataTransfer synchronously. Leave ordinary text, code, tables and
// rich selections to the editing surface that received the paste.
function capture(data:DataTransfer):ClipboardPaste|Promise<ClipboardPaste>|undefined{
  const text=data.getData('text/plain');
  const uri=clipboardUrl(data);
  const html=data.getData('text/html');
  const files=taskInputClipboardFiles(data);
  const share=clipboardShare(data,files);
  if(share)return {images:[],links:[share]};
  const images=clipboardPictures(html)?.files??files.filter(isPreviewableNotePicture);
  if(images.length)return {images,links:[],text:text&&!/^file:/iu.test(text)&&!images.some(f=>f.name===text)?text:undefined};
  if(files.some(f=>f.type.startsWith('image/')))throw Error('请粘贴 PNG、JPEG、WebP、GIF 或 HEIC 图片。');
  const read=desktopHost()?.readPastedPictures;
  if(read&&!files.length&&(!text||/^file:/iu.test(text)||/^file:/iu.test(uri))&&(!html||/^file:/iu.test(uri))){
    return read().then(rows=>({images:rows.map(row=>new File([new Uint8Array(row.bytes)],row.name,{type:row.type})),links:[]}));
  }
}

export function acceptNotePaste(event:ClipboardInput,insert:(paste:ClipboardPaste)=>void|Promise<void>,warn:(reason:string)=>void){
  const fail=(error:unknown)=>warn(error instanceof Error?error.message:'未能粘贴图片，请重试。');
  try{
    const data=capture(event.clipboardData);
    if(!data)return;
    event.preventDefault();event.stopPropagation();
    if(data instanceof Promise){
      void data.then(paste=>paste.images.length?insert(paste):undefined).catch(fail);
    }else void Promise.resolve(insert(data)).catch(fail);
  }catch(error){event.preventDefault();fail(error)}
}
