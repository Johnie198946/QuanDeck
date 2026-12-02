import { mutateKnowledge } from './knowledgeStore';
import type { KnowledgeNote } from './knowledgeNotes';
import type { OutputAttachment } from './types';

export const pictureFonts = {
  system: { name: '系统 · 苹方', css: '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif' },
  sans: { name: 'Helvetica Neue', css: '"Helvetica Neue", Arial, sans-serif' },
  song: { name: '宋体', css: '"Songti SC", "STSong", Georgia, serif' },
  kai: { name: '楷体', css: '"Kaiti SC", "STKaiti", cursive' },
  serif: { name: 'Times New Roman', css: '"Times New Roman", Georgia, serif' },
  mono: { name: 'Menlo', css: 'Menlo, Monaco, monospace' },
} as const;
export type PictureFont = keyof typeof pictureFonts;
export interface PicturePoint { id:string; x:number; y:number; text:string }
export interface PictureText extends PicturePoint {
  font:PictureFont; size:number; color:string; align:'left'|'center'|'right'; bold:boolean; highlight?:string;
}
export interface PictureInfo {
  title:string; description:string; titlePosition:'inside'|'outside'; groupId?:string;
  layers:PictureText[]; pins:PicturePoint[]; revision?:string;
}
export interface PictureGroup {id:string; name:string; description:string}
export interface PictureGallery {groups:PictureGroup[]; pictures:Record<string,PictureInfo>}
export const shortPictureTitle=(value:string)=>Array.from(value.trim()).slice(0,20).join('');
export const defaultPictureInfo=(name:string):PictureInfo=>({
  title: shortPictureTitle(name.replace(/\.[a-z0-9]+$/iu,'')) || '未命名图片',description:'',titlePosition:'outside',layers:[],pins:[],
});
export const pictureLegend=(info:PictureInfo)=>[
  info.title, info.description,...info.pins.map((pin,index)=>(index+1)+' · '+pin.text),
].filter(Boolean).join('\n');

function ownedGallery(note:KnowledgeNote|undefined,fileId?:string) {
  if(!note || note.archivedAt)throw Error('这篇笔记已移除。');
  if(fileId && !note.attachments.some(file=>file.id===fileId))throw Error('图片已移除，请重新打开图库。');
  return note.pictureGallery??={groups:[],pictures:{}};
}
export function saveNotePicture(noteId:string,fileId:string,baseRevision:string|undefined,info:PictureInfo) {
  const title=shortPictureTitle(info.title);
  if(!title || info.pins.some(pin=>!pin.text.trim()) || info.layers.some(layer=>!layer.text.trim()))throw Error('请填写图题、文字层和标记说明。');
  const revision=crypto.randomUUID();
  return mutateKnowledge(lib=>{
    const gallery=ownedGallery(lib.notes.find(note=>note.id===noteId),fileId);
    if(gallery.pictures[fileId]?.revision!==baseRevision)throw Error('这张图片已在其他窗口更改。请重新打开后编辑。');
    if(info.groupId && !gallery.groups.some(group=>group.id===info.groupId))throw Error('分组已更改，请重新选择。');
    gallery.pictures[fileId]={...info,title,description:info.description.trim(),revision};
  },noteId);
}
export function savePictureGroup(noteId:string,name:string,description:string,fileIds:ReadonlySet<string>) {
  const label=name.trim(),id=crypto.randomUUID(),revision=crypto.randomUUID();
  if(!label || !fileIds.size)throw Error('请填写用途并选择图片。');
  return mutateKnowledge(lib=>{
    const note=lib.notes.find(item=>item.id===noteId);
    const gallery=ownedGallery(note);
    if(gallery.groups.some(group=>group.name===label))throw Error('已有同名分组，请从图片编辑器选择。');
    const group={id,name:label,description:description.trim()};
    for(const fileId of fileIds){
      const file=note!.attachments.find(file=>file.id===fileId);
      if(!file)throw Error('有图片已移除，请重新选择。');
      gallery.pictures[fileId]={...(gallery.pictures[fileId]??defaultPictureInfo(file.name)),groupId:id,revision};
    }
    gallery.groups.push(group);
  },noteId);
}
interface PictureSuggestion {fileId:string;title:string;description:string;group:string;groupDescription:string}
export function applyPictureSuggestions(noteId:string,suggestions:PictureSuggestion[],starting:Map<string,string|undefined>) {
  return mutateKnowledge(lib=>{
    const note=lib.notes.find(item=>item.id===noteId);
    const gallery=ownedGallery(note);
    for(const suggestion of suggestions) {
      const file=note!.attachments.find(file=>file.id===suggestion.fileId);
      if(!file)continue;
      const current=gallery.pictures[file.id];
      if(current?.revision!==starting.get(file.id))continue;
      let group=gallery.groups.find(item=>item.name===suggestion.group);
      if(!group){group={id:crypto.randomUUID(),name:suggestion.group,description:suggestion.groupDescription};gallery.groups.push(group);}
      gallery.pictures[file.id]={...(current??defaultPictureInfo(file.name)),groupId:group.id,title:shortPictureTitle(suggestion.title),
        description:suggestion.description,revision:crypto.randomUUID()};
    }
  },noteId);
}
export type GalleryAttachment=OutputAttachment & { pictureSourceId?:string };
