import {KNOWLEDGE_FILES, type KnowledgeNote} from './knowledgeNotes';
import {normalFileLimit, removeOutputFile, saveOutputFile} from './outputFiles';
import type {OutputAttachment} from './types';

export type PastedLink={url:string;label:string};
export type NotePaste={images:File[];links:PastedLink[]};
export type ClipboardPaste=NotePaste&{text?:string};
export type TurnMedia={imageIds?:string[];links?:PastedLink[];photoBrief?:import('./photoBrief').PhotoPurpose};

// Markdown copied from a chat or a document can arrive as plain text only.
// Require the divider row so prose containing a vertical bar stays prose.
export function markdownRows(text: string): string[][] | undefined {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2 || !lines[0].includes("|") || !lines[1].includes("|")) return;
  const split = (line: string) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, "|"));
  const header = split(lines[0]);
  const divider = split(lines[1]);
  if (header.length !== divider.length || !divider.every(cell => /^:?-{1,}:?$/.test(cell))) return;
  if (!lines.slice(2).every(line => line.includes("|"))) return;
  return [header, ...lines.slice(2).map(split)];
}

export function tsvRows(text: string): string[][] | undefined {
  if (!text.includes("\t")) return;
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  const input = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"' && quoted && input[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (c === '"' && (quoted || !cell)) quoted = !quoted;
    else if (!quoted && (c === "\t" || c === "\n")) {
      row.push(cell);
      cell = "";
      if (c === "\n") {
        rows.push(row);
        row = [];
      }
    } else cell += c;
  }
  if (quoted) return;
  if (row.length || cell) rows.push([...row, cell]);
  // Some spreadsheet apps omit the trailing tabs of empty cells.
  return rows.some(r => r.length > 1) ? rows : undefined;
}

export function shareSite(value:string){
  try{
    const url=new URL(value),host=url.hostname;
    if(!/^https?:$/u.test(url.protocol)||url.port||url.username||url.password||url.href.length>4096||
      !host.includes('.')||/^\d+\.\d+\.\d+\.\d+$/u.test(host)||/(?:^|\.)(?:local|localhost|internal|lan|test|invalid|onion)\.?$/iu.test(host))return;
    if(/^(?:mp|channels)\.weixin\.qq\.com$/iu.test(host))return '微信';
    if(/(?:^|\.)(?:xhslink\.(?:com|cn)|(?:xiaohongshu|rednote)\.com)$/iu.test(host))return '小红书';
    if(/(?:^|\.)(?:douyin|iesdouyin)\.com$/iu.test(host))return '抖音';
    return host.replace(/^www\./iu,'');
  }catch{return}
}

const socialShare=new Set(['微信','小红书','抖音']);
const pastedUrls=/https?:\/\/[^\s<>"'〔〕【】，。！？；、：（）\u200b\ufeff]+/giu;
const shareText=(s:string)=>s.replace(/[\u200b\ufeff]/gu,'').replace(/\s+/gu,' ').trim();

// Only peel off wrappers used by the share sheet. Leave paragraphs containing
// links and selections with multiple destinations in the text editor.
function shareCaption(site:string,copy:string){
  let title=shareText(copy),source:string|undefined;
  if(site==='小红书'){
    title=title.replace(/(?:😆|😁|😄|🤩|😊|😎)\s*[A-Za-z0-9_-]{6,}\s*(?:😆|😁|😄|🤩|😊|😎)/gu,' ')
      .replace(/[,，\s]*(?:复制(?:本条信息|链接|口令)?后?|打开[【〖]?小红书)[^。]{0,80}(?:小红书|打开|查看).*$/iu,'').trim();
    const bracket=title.match(/^(?:\d{1,4}\s*)?【([\s\S]+)】[,\s，]*$/u);
    const pc=(bracket?.[1]??title).replace(/\s*[|｜]\s*小红书(?:\s*-\s*你的生活兴趣社区)?$/u,'');
    const split=pc.lastIndexOf(' - ');
    if(split>0&&(bracket||pc!==title)&&pc.length-split<84){
      title=pc.slice(0,split);source=pc.slice(split+3).trim();
    }else title=pc;
  }else if(site==='抖音'){
    const work=title.match(/^(?:[^【]{0,100})【([^】]{1,80})的(?:作品|视频|图文)】\s*(.*)$/u);
    if(work){source=work[1].trim();title=work[2]}
    title=title.replace(/^(?:\d+\.\d+\s+)?(?:复制(?:此链接[，,]\s*)?打开抖音|打开抖音)[，,。\s]*(?:看看|直接观看)?/u,'')
      .replace(/[,，\s]*复制此链接[，,]?\s*打开抖音.*$/u,'');
  }
  return {title:shareText(title).slice(0,180),source};
}

// Some rich-text editors escape the colon in a pasted share. Only undo
// that escape for the scheme. The normal public URL checks still apply.
export const shareTextLinks=(text:string)=>text.replace(/\b(https?)\\:(?=\/\/(?:xhslink\.(?:com|cn)|(?:www\.)?(?:xiaohongshu|rednote)\.com)\/)/giu,'$1:');
export function pastedShare(text:string,anchor?:{href?:string;label?:string;title?:string}){
  if(text.length>8192)return;
  const plain=shareTextLinks(text).trim().replace(/^[\u200b\ufeff]+|[\u200b\ufeff]+$/gu,'');
  const md=plain.match(/^\[([^\]\r\n]*)\]\(\s*<?(https?:\/\/[^\s<>]+?)>?(?:\s+"[^"\r\n]*")?\s*\)$/iu);
  const link=md?.[2]??plain.match(/^<(https?:\/\/[^<>\s]+)>$/iu)?.[1];
  const found=link?[]:[...plain.matchAll(pastedUrls)];
  if(found.length>1)return;
  let address=link??found[0]?.[0];
  if(!address&&/^www\.[^<>\s]+$/iu.test(plain))address='https://'+plain;
  let copy=md&&md[1]!==address?md[1]:'';
  if(!link&&found.length){
    const raw=found[0][0];
    address=raw.replace(/[.,;!]+$/u,'');
    if(address.endsWith(')')&&!address.includes('('))address=address.replace(/\)+$/u,'');
    if(address.endsWith(']')&&!address.includes('['))address=address.replace(/\]+$/u,'');
    const before=plain.slice(0,found[0].index).trim();
    const after=plain.slice(found[0].index!+raw.length).replace(/^[，。、；！\s]+/u,'').trim();
    const site=shareSite(address);
    if((before||after)&&(!site||!socialShare.has(site)||before.length+after.length>1600))return;
    // Douyin and RedNote append a share code and instructions after the URL.
    copy=site==='微信'?[before,after].filter(Boolean).join(' '):before||(/复制|打开|[:@/]/u.test(after)?'':after);
  }
  if(!address){
    if(!anchor?.href||plain&&shareText(anchor.label??'')!==shareText(plain))return;
    address=anchor.href;
  }
  const site=shareSite(address);
  if(!site)return;
  const url=new URL(socialShare.has(site)?address.replace(/^http:/iu,'https:'):address).href;
  const heading=anchor?.title||anchor?.label||'';
  const {title,source}=shareCaption(site,copy||(/^https?:\/\//iu.test(heading)?'':heading));
  return {url,label:title||url,hint:{title,source}};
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
