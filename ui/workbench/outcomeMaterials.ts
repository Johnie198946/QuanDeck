import { outcomeUrl } from '../../src/data/noteTodos';
import { KNOWLEDGE_FILES } from '../../src/data/knowledgeNotes';
import type { PublishedAttachmentPreview } from '../../src/data/outputFiles';
import type { OutputAttachment } from '../../src/data/types';
import type { BoardResult } from '../../src/components/homepage/homeBoardData';
import { outcomeDocument, type OutcomeRow } from './outcomeDocument';

export type MaterialPart = OutcomeRow['trail'][number];
export type MaterialFile = {file:OutputAttachment; storage:string; owner?:import('../../src/data/workbenchTaskBrief').WorkbenchFileOwner; noteId?:string; outputId?:string; published?:PublishedAttachmentPreview};
export type Material = {
  id:string; name:string; type:string; description:string; part:MaterialPart;
  file?:MaterialFile; href?:string; text?:string; delivery?:BoardResult;
};
// These fields are the exact attachments/links in the slot or version projected by boardResults.
type ReviewDelivery = BoardResult & {materialPins?:Record<string,PublishedAttachmentPreview>; attachments?:OutputAttachment[]; links?:{label:string;url:string}[]; outputId?:string};

export function fileType(file:OutputAttachment) {
  const extension = file.name.toLowerCase().split('.').at(-1);
  if (/^(jpg|jpeg|png|gif|webp|avif|bmp|svg)$/.test(extension || '') || file.type.startsWith('image/')) return '图片';
  if (/^docx?$/.test(extension || '') || /wordprocessingml|msword/i.test(file.type)) return 'Word 文档';
  if (/^xlsx?$/.test(extension || '') || /spreadsheetml|ms-excel/i.test(file.type)) return 'Excel 表格';
  if (extension==='pdf' || file.type==='application/pdf') return 'PDF 文档';
  if (extension==='pptx' || extension==='ppt') return '演示文稿';
  return file.name.includes('.') ? extension!.toUpperCase()+' 文件' : '文件';
}

function linkName(href:string,label?:string) {
  if (label?.trim() && label!==href) return label.trim();
  const parsed=new URL(href);
  let last=parsed.pathname.split('/').filter(Boolean).at(-1) || '';
  try { last=decodeURIComponent(last); } catch { /* Keep the literal path when a URL uses malformed escapes. */ }
  return last && !/^index\.(?:html?|php)$/i.test(last) ? last : parsed.host;
}

export function materialsFor(part:MaterialPart,includeText:boolean):Material[] {
  const items:Material[]=[];
  const doc=outcomeDocument(part);
  const savedDescription=part.outcome?.text ?? part.resultText ?? '';
  const pushFile=(file:OutputAttachment,storage:string,noteId?:string,result?:ReviewDelivery)=>{
    items.push({id:JSON.stringify([part.entry.key,result?.id,'file',file.id]),name:file.name,type:fileType(file),
      description:result?.text ?? savedDescription,part,file:{file,storage,noteId,outputId:result?.outputId,published:result?.materialPins?.[file.id]},delivery:result});
  };
  const pushLink=(candidate:string|undefined,label?:string,result?:ReviewDelivery)=>{
    const href=candidate && outcomeUrl(candidate);
    if (href) items.push({id:JSON.stringify([part.entry.key,result?.id,'url',href]),name:linkName(href,label),type:'网页链接',
      description:result?.text ?? savedDescription,part,href,delivery:result});
  };
  if ('noteId' in part.entry) {
    for(const f of part.outcome?.files || []) pushFile(f,KNOWLEDGE_FILES,part.entry.noteId);
    pushLink(part.outcome?.url);
  } else {
    for(const result of part.delivered as ReviewDelivery[]) {
      const n=items.length;
      for(const f of result.attachments || []) pushFile(f,part.entry.projectId,undefined,result);
      for(const link of result.links || []) pushLink(link.url,link.label,result);
      if(includeText && n===items.length) items.push({id:JSON.stringify([part.entry.key,result.id,'text']),
        name:result.title,type:'文字成果',description:result.text || '',part,text:result.text || '',delivery:result});
    }
  }
  if(includeText && !items.length && part.resultText?.trim()) {
    items.push({id:JSON.stringify([part.entry.key,'text']),name:doc.title,type:'文字成果',description:doc.body,
      part,text:doc.body || part.resultText.trim()});
  }
  return items;
}

export function shelfMaterials(rows:OutcomeRow[]) {
  return rows.flatMap(row=>row.trail.flatMap(part=>materialsFor(part,true)));
}
