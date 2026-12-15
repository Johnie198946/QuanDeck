import type { ReactNode } from 'react';
import { safeNoteUrl } from '../../src/components/knowledge/NoteInlineCards';
import { Icon } from '../../src/components/ui/Icon';
import type { CollectionIcon } from '../../src/data/projectCollectionIndex';
import type { OutputAttachment } from '../../src/data/types';
import { fileType } from '../../src/data/projections/outcomeMaterials';
import {collectionPlace} from './collectionPlace';
import {collectionTextFormat} from './collectionText';
import type { ProjectCollectionItem } from './projectSpaceCollectionData';

export const iconNames:Record<CollectionIcon,string>={folder:'文件夹',bookmark:'书签',train:'列车',bed:'住宿',map:'地图',utensils:'餐饮',ticket:'票券',camera:'相机',star:'星标',flag:'旗帜',pin:'地点',tag:'标签'};
const paths:Partial<Record<CollectionIcon,ReactNode>>={
  train:<><rect x="5.5" y="3.5" width="13" height="15" rx="3"/><path d="M6 11h12m-10 8-2 2m10-2 2 2M9 15h.1m5.9 0h.1M12 5v6"/></>,
  bed:<><path d="M3 5v15m0-4h18v4M3 12h18v4M5.5 12V8.5h5V12m2 0V8h4.2c2.4 0 4.3 1.7 4.3 4"/></>,
  map:<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Zm6-3v15m6-12v15"/>,
  utensils:<><path d="M6 3v5m3-5v5m3-5v5c0 2-1 3.5-3 3.5S6 10 6 8m3 3.5V21m9-18c-2.1 2-3.2 5.6-3 10h3m0-10v18"/></>,
  ticket:<path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4Zm9 2v1m0 3v1m0 3v.5"/>,
  camera:<><path d="M3 7h4l1.5-2.5h7L17 7h4v12H3Z"/><circle cx="12" cy="12.5" r="3.2"/></>,
  flag:<path d="M5 21V4c5-3 8 4 14 0v10c-6 4-9-3-14 0"/>,
  tag:<><path d="M3.5 4h8.2l9 8.9L13 20.5l-9.5-9.4Z"/><circle cx="8" cy="8.5" r="1"/></>,
};
export function CollectionGlyph({name,size=18}:{name:CollectionIcon;size?:number}) {
  const node=paths[name];
  return node?<svg aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" width={size} height={size} viewBox="0 0 24 24">{node}</svg>:
    <Icon name={name==='folder'||name==='bookmark'||name==='pin'||name==='star'?name:'folder'} size={size}/>;
}

export const singleLink=(item:ProjectCollectionItem)=>{
  const firstLine=item.text.trim().split('\n')[0];
  return /^https?:\/\/[^\s]+$/iu.test(firstLine)?safeNoteUrl(firstLine):'';
};
export function attachmentFormat(file:OutputAttachment) {
  if (/\.html?$/iu.test(file.name)) return 'HTML';
  if (/\.(txt|md|csv)$/iu.test(file.name)) return '文本';
  return fileType(file);
}
export function formatsFor(item:ProjectCollectionItem) {
  if(item.flight)return ['航班'];
  return item.files?.length ? [...new Set(item.files.map(attachmentFormat))] : [item.source==='chat'?'对话':collectionPlace(item.text)?'地点':singleLink(item)?'网页链接':collectionTextFormat(item.text,!!item.quoteId)];
}
export const materialFormat=(item:ProjectCollectionItem)=>formatsFor(item).join(' · ');
export function excerpt(text:string) {
  return text.replace(/!?\[([^\]]*)\]\([^)]+\)/gu,'$1').replace(/^[#>*\s-]+/gmu,'').replace(/\s+/gu,' ').trim().slice(0,260);
}

const glyphLetters:Record<string,string>={'PDF 文档':'PDF','Word 文档':'W','Excel 表格':'X','演示文稿':'P','HTML':'‹›'};
export function FormatGlyph({format}:{format:string}) {
  const letter=glyphLetters[format];
  return <span className="qcf-format" data-format={letter || 'note'} aria-hidden="true" title={format}>{letter ?
    <svg aria-hidden="true" width="20" height="22" viewBox="0 0 20 22" fill="none"><path d="M4 1.8h8.6L17 6.3V20H4Z" fill="currentColor" opacity=".08" stroke="none"/><path d="M4 1.8h8.6L17 6.3V20H4Zm8.5 0v4.8H17" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round"/><text x="9.9" y="15.5" textAnchor="middle" fill="currentColor" fontFamily="Arial,sans-serif" fontSize={letter==='PDF'?5.6:8.8} fontWeight="700">{letter}</text></svg>
    : <Icon name={format==='航班'?'airplane':format==='图片'?'picture':format==='地点'?'pin':format==='对话'?'message':format==='表格'?'table':format==='网页链接'?'link':format==='笔记'?'pencil':'list-bullets'} size={15}/>}</span>;
}
