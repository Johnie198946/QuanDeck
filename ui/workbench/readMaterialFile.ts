import {readKnowledge} from '../../src/data/knowledgeStore';
import {renderPictureReference} from '../../src/data/pictureComposition';
import { readNoteFilePreview } from '../../src/data/noteFilePreview';
import { readOutputBlob, readOutputPreview } from '../../src/data/outputFiles';
import { desktopHost, type RuntimeAttachmentPreview } from '../../src/integration/desktop';
import { loadReviewFile } from './monitorFile';
import type { MaterialFile } from '../../src/data/projections/outcomeMaterials';

const extraImage:Record<string,string>={avif:'image/avif',bmp:'image/bmp',svg:'image/svg+xml',ico:'image/x-icon'};
const safeBrowserImage=/^image\/(?:png|jpeg|gif|webp|avif|bmp|x-ms-bmp|svg\+xml|x-icon|vnd.microsoft.icon)$/i;
export async function checkedMaterialBlob({storage,file,published}:MaterialFile) {
  const blob=await readOutputBlob(storage,file.id);
  if(blob.size!==file.size)throw Error('材料大小与记录不符。');
  const hash=published?.contentHash || file.sha256;
  if(hash) {
    const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    const fingerprint=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
    if(fingerprint!==hash.toLowerCase())throw Error('原件与该版本记录的内容不一致。');
  }
  return blob;
}
export async function readMaterialFile(source:MaterialFile,thumbnail=false):Promise<RuntimeAttachmentPreview> {
  const {file,storage,noteId,outputId,published}=source,host=desktopHost();
  if(noteId && /^image\//iu.test(file.type)){
    const note=(await readKnowledge()).notes.find(row=>row.id===noteId&&!row.archivedAt);
    const info=note?.pictureGallery?.pictures[file.id];
    if(info){
      const picture=await renderPictureReference(noteId,file,info);
      return {kind:'image',name:picture.name,path:'',size:picture.size,mime:picture.type,bytes:new Uint8Array(await picture.arrayBuffer())};
    }
  }
  // The native readers can produce a system thumbnail for older Office files.
  if(noteId && host?.previewKnowledgeAttachment)return readNoteFilePreview(noteId,file);
  if(source.owner && !published && host?.previewWorkbenchMaterial)return host.previewWorkbenchMaterial(storage,source.owner,file.id,thumbnail);
  if(!noteId && host?.previewOutputAttachment)return readOutputPreview(storage,outputId??'',file,published);
  if(file.size>25*1024*1024)throw Error('材料超过 25 MB 的浏览器预览上限，可下载原件。');
  const ext=file.name.split('.').at(-1)?.toLowerCase()||'';
  if(['doc','xls','ppt'].includes(ext))throw Error('浏览器无法预览此旧版格式，请下载原件后打开。');
  const mime=extraImage[ext] || (safeBrowserImage.test(file.type)?file.type:undefined);
  if(mime) {
    const blob=await checkedMaterialBlob(source);
    // The Blob is rendered as an image; SVG scripts and external resources cannot run.
    return {kind:'image',name:file.name,path:'',size:file.size,mime,bytes:new Uint8Array(await blob.arrayBuffer())};
  }
  if(noteId) return readNoteFilePreview(noteId,file);
  if(published) {
    if (!/\.(?:docx|xlsx|pptx)$/i.test(file.name))return readOutputPreview(storage,outputId??'',file,published);
    const blob=await checkedMaterialBlob(source),kind=ext==='docx'?'document':ext==='xlsx'?'spreadsheet':'slides';
    const {parseOfficePreview}=await import('../../desktop/app/office-preview.mjs');
    return {name:file.name,path:'',size:file.size,...parseOfficePreview(new Uint8Array(await blob.arrayBuffer()),kind)};
  }
  return loadReviewFile(storage,outputId,file);
}
