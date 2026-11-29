import type {MethodInput} from './methodImport';

const smallFileLimit=25*1024*1024;
export const workbookLimit=256*1024*1024;
export function recognitionFileLimit(file:File){
  return /\.xlsx$/i.test(file.name)?workbookLimit:smallFileLimit;
}

/** Strip media before crossing Electron IPC. All worksheet data and hyperlink references survive. */
export async function recognitionFileInput(file:File):Promise<MethodInput> {
  if(file.size>recognitionFileLimit(file))throw Error('文件超过可识别的大小。');
  const bytes=await file.arrayBuffer();
  if(/\.pdf$/i.test(file.name)&&!navigator.userAgent.includes('Macintosh')){
    const {readPdfPages}=await import('./recognitionPdf');
    return {kind:'pdf-text',name:file.name,pages:await readPdfPages(bytes)};
  }
  if(file.size<=smallFileLimit)return {kind:'file',name:file.name,bytes};
  const {unzipSync,zipSync}=await import('fflate');
  let count=0, xmlBytes=0, omittedMedia=0;
  const parts=unzipSync(new Uint8Array(bytes),{filter:entry=>{
    if(++count>25000)throw Error('工作簿包含太多部件。');
    if(entry.name.startsWith('xl/media/'))omittedMedia++;
    if(!/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml|worksheets\/_rels\/[^/]+\.rels)$/.test(entry.name))return false;
    xmlBytes+=entry.originalSize;
    if(entry.originalSize>16*1024*1024||xmlBytes>60*1024*1024)throw Error('工作表文字部件过大。');
    return true;
  }});
  if(!parts['xl/workbook.xml'])throw Error('缺少 Excel 工作簿。');
  const packed=zipSync(parts,{level:1});
  if(packed.length>smallFileLimit)throw Error('工作表文字超过单次导入容量。');
  return {kind:'file',name:file.name,bytes:new Uint8Array(packed).buffer,omittedMedia};
}
