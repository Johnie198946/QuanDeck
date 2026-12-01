import type { ChatMaterial } from '../../src/data/projectChatRecords';
export type { ChatMaterial } from '../../src/data/projectChatRecords';
import { saveOutputFile } from '../../src/data/outputFiles';

export const materialName=(item:ChatMaterial)=>item.kind==='link'?item.url:item.file.name;
export const materialId=(item:ChatMaterial)=>item.kind==='link'?item.url:item.file.id;

export function chatLink(text:string) {
  try {
    const url=new URL(text.trim());
    if(['https:','http:'].includes(url.protocol) && !url.username && !url.password)return url.href;
  }catch { /* An incomplete address stays in the link field. */ }
}

export async function saveChatFile(project:string,upload:File,kind:'file'|'receipt'):Promise<ChatMaterial> {
  const file=await saveOutputFile(project,upload);
  let excerpt='';
  try {
    if(/\.(?:md|txt|csv|log|diff|patch|json)$/i.test(file.name))excerpt=await upload.slice(0,16000).text();
    else if(/\.(?:docx|xlsx|pptx)$/i.test(file.name)) {
      const {parseOfficePreview}=await import('../../desktop/app/office-preview.mjs');
      const kind=/\.docx$/i.test(file.name)?'document':/\.xlsx$/i.test(file.name)?'spreadsheet':'slides';
      const data=parseOfficePreview(new Uint8Array(await upload.arrayBuffer()),kind) as import('../../src/integration/desktop').RuntimeAttachmentPreview;
      if(data.kind==='document')excerpt=data.blocks.map(block=>block.kind==='table'?block.rows.map(row=>row.join('\t')).join('\n'):block.text).join('\n');
      if(data.kind==='spreadsheet')excerpt=data.sheets.map(sheet=>[sheet.name,...sheet.rows.map(row=>row.cells.map(cell=>cell.text).join('\t'))].join('\n')).join('\n\n');
      if(data.kind==='slides')excerpt=data.slides.map(lines=>lines.join('\n')).join('\n\n');
    }
  }catch { /* The original is still available to open even without a text extract. */ }
  return {kind,file,...(excerpt.trim()&&{excerpt:excerpt.trim().slice(0,3000)})};
}
export function materialContext(entries:readonly ChatMaterial[]) {
  return entries.map(item=>item.kind==='link'?{网址:item.url}:{文件名:item.file.name,类型:item.kind==='receipt'?'凭证':'附件',正文摘录:item.excerpt});
}
export function localMaterialSummary(entries:readonly ChatMaterial[]) {
  return entries.map(item=>item.kind==='link'?'已附上链接：'+item.url:
    item.excerpt ? item.file.name+'\n\n'+item.excerpt : '已附上'+(item.kind==='receipt'?'凭证':'文件')+'「'+item.file.name+'」。可以在消息中打开原件。').join('\n\n');
}
