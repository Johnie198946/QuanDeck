import {KNOWLEDGE_FILES, type KnowledgeNote} from './knowledgeNotes';
import {normalFileLimit, removeOutputFile, saveOutputFile} from './outputFiles';
import type {OutputAttachment} from './types';

export type PastedLink={url:string;label:string};
export type NotePaste={images:File[];links:PastedLink[]};
export type ClipboardPaste=NotePaste&{text?:string};
export type TurnMedia={imageIds?:string[];links?:PastedLink[]};

export function shareSite(value:string){
  try{
    const url=new URL(value),host=url.hostname;
    if(!/^https?:$/u.test(url.protocol)||url.port||url.username||url.password||url.href.length>4096||
      !host.includes('.')||/^\d+\.\d+\.\d+\.\d+$/u.test(host)||/(?:^|\.)(?:local|localhost|internal|lan|test|invalid|onion)\.?$/iu.test(host))return;
    if(/^(?:mp|channels)\.weixin\.qq\.com$/iu.test(host))return '微信';
    if(/(?:^|\.)(?:xhslink|xiaohongshu|rednote)\.com$/iu.test(host))return '小红书';
    if(/(?:^|\.)(?:douyin|iesdouyin)\.com$/iu.test(host))return '抖音';
    return host.replace(/^www\./iu,'');
  }catch{return}
}

const labelText=(text:string)=>text.replace(/[[\]\\\r\n]/gu,' ').trim()||'图片';
export function pastedMarkdown(links:PastedLink[],images:Pick<OutputAttachment,'id'|'name'>[]){
  return [
    ...links.map(({url,label})=>'['+labelText(label)+'](<'+url+'> "预览卡片")'),
    ...images.map(f=>'!['+labelText(f.name)+'](attachment:'+f.id+')'),
  ];
}

// A preview is a view of the URL. Its fetched title and description never
// replace the user's message or become instructions to an Agent.
export function pasteQuestion(text:string,links:PastedLink[],images:number){
  return [text.trim()?text:'',...links.map(link=>link.url)].filter(Boolean).join('\n')||
    (images?'请看'+(images===1?'这张':'这 '+images+' 张')+'图片。':'');
}
export function questionCaption(question:string,media?:TurnMedia){
  if(!media)return question;
  const suffix=pasteQuestion('',media.links??[],media.imageIds?.length??0);
  if(question===suffix)return '';
  return media.links?.length&&question.endsWith('\n'+suffix)?question.slice(0,-suffix.length-1):question;
}

export function turnMedia(links:PastedLink[],files:OutputAttachment[]):TurnMedia|undefined{
  if(links.length||files.length)return {
    ...links.length&&{links},...files.length&&{imageIds:files.map(f=>f.id)},
  };
}

export function checkChatImages(images:Pick<OutputAttachment,'size'|'type'>[]){
  if(images.length>4)throw Error('每轮对话最多发送 4 张图片。');
  if(images.reduce((sum,f)=>sum+f.size,0)>8*1024*1024)throw Error('每轮图片合计最多 8 MB，请移除部分图片或缩小后再发送。');
}
export function chatFiles(note:KnowledgeNote,ids:string[]){
  const files=ids.map(id=>note.attachments.find(file=>file.id===id));
  if(files.some(file=>!file)||new Set(ids).size!==ids.length)throw Error('图片已移除，请重新粘贴。');
  return files as OutputAttachment[];
}

// Modal editors hold local objects until Save. Removed or undone placeholders
// have no disk footprint. Only replace exact, self-issued attachment ids.
export function savePastedDraft<T>(body:string,images:Map<string,File>,commit:(body:string,files:OutputAttachment[])=>Promise<T>){
  const used=[...images].filter(([id])=>body.includes('(attachment:'+id+')'));
  return withPastedImages(used.map(([,file])=>file),files=>{
    const value=used.reduce((text,[id],i)=>text.split('(attachment:'+id+')').join('(attachment:'+files[i].id+')'),body);
    return commit(value,files);
  });
}

// Persist originals only when saving a note or admitting a turn. Clean up
// only the files created by this attempt if the owner rejects the change.
export async function withPastedImages<T>(images:File[],commit:(files:OutputAttachment[])=>Promise<T>){
  const saved:OutputAttachment[]=[];
  try{
    for(const file of images){
      if(!file.size||file.size>normalFileLimit||!/^image\/(?:png|jpeg|webp|gif|heic|heif)$/iu.test(file.type))
        throw Error('请粘贴 25 MB 以内的 PNG、JPEG、WebP、GIF 或 HEIC 图片。');
      saved.push(await saveOutputFile(KNOWLEDGE_FILES,file));
    }
    return await commit(saved);
  }catch(error){
    await Promise.allSettled(saved.map(file=>removeOutputFile(KNOWLEDGE_FILES,file.id)));
    throw error;
  }
}
