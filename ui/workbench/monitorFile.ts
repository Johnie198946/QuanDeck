import type { OutputAttachment } from '../../src/data/types';
import { readOutputBlob, readOutputPreview } from '../../src/data/outputFiles';
import type { RuntimeAttachmentPreview } from '../../src/integration/desktop';
import { desktopHost } from '../../src/integration/desktop';
import { prepareHtmlPreview } from '../../src/components/runtime/sanitizeHtmlDocument';

export function isReviewSourceFile(name: string) {
  return /\.(?:c|cc|cpp|h|hpp|java|kt|swift|go|rs|py|rb|ts|tsx|js|jsx|mjs|cjs|vue|svelte|css|scss|sql|sh|json|ya?ml|toml|xml|diff|patch)$/i.test(name);
}

export async function loadReviewFile(project:string,output:string|undefined,file:OutputAttachment,review?:{kind:'review';artifactId:string;hash:string;scope:string}):Promise<RuntimeAttachmentPreview>{
  const host=desktopHost();
  if(host?.previewOutputAttachment)return host.previewOutputAttachment(project,output??'',file.id,review);
  const ext=file.name.split('.').pop()?.toLowerCase(),kind=ext==='pptx'?'slides':ext==='docx'?'document':ext==='xlsx'?'spreadsheet':undefined;
  const sourceFile = isReviewSourceFile(file.name);
  const original = file.sha256 || sourceFile ? await readOutputBlob(project, file.id) : undefined;
  if (original && (original.size !== file.size || original.size > 25 * 1024 * 1024)) {
    throw Error('附件大小与记录不一致，或已超过预览上限。');
  }
  if(file.sha256 && original){
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await original.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
    if(digest!==file.sha256.toLowerCase())throw Error('文件内容与此次提交记录不一致。');
  }
  if (sourceFile && original) {
    const limit = 100_000;
    const chunk = await original.slice(0, limit).arrayBuffer();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let source: string;
    try {
      source = decoder.decode(chunk, { stream: original.size > limit });
      if (source.includes('\u0000')) throw Error();
    } catch {
      throw Error('此文件无法作为 UTF-8 文本显示，可下载原文件查看。');
    }
    const lines = source.split(/\r?\n/, 2501);
    return { name: file.name, path: '', size: file.size, kind: 'text', text: lines.slice(0, 2500).join('\n'),
      truncated: original.size > limit || lines.length > 2500 };
  }
  if(!kind)return readOutputPreview(project,output??'',file);
  const blob=await readOutputBlob(project,file.id);
  if(blob.size!==file.size||blob.size>20*1024*1024)throw Error('文件大小与记录不符或超过预览上限。');
  const {parseOfficePreview}=await import('../../desktop/app/office-preview.mjs');
  return {name:file.name,path:'',size:file.size,...parseOfficePreview(new Uint8Array(await blob.arrayBuffer()),kind)};
}
export function htmlText(html:string) {
  // Parse the already sanitised document to plain text. Render strings only in the parent origin.
  const doc=new DOMParser().parseFromString(prepareHtmlPreview(html).html,'text/html');
  doc.querySelectorAll('style,title,script').forEach(node=>node.remove());
  const blocks:string[]=[];
  function visit(node:Node) {
    if(node.nodeType===3){const value=node.textContent?.trim();if(value)blocks.push(value);return;}
    if(!(node instanceof Element))return;
    if(node.matches('h1,h2,h3,h4,h5,h6,li,p,td,th,blockquote,pre,figcaption')){
      const value=node.textContent?.trim();if(value)blocks.push(value);return;
    }
    node.childNodes.forEach(visit);
  }
  visit(doc.body);return blocks;
}
