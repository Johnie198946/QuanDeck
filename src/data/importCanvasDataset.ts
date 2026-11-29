import { applyDatasetSources, datasetUrl, MAX_DATASET_TEXT, structuredSample, type CanvasDataset, type CanvasDatasetSource } from './canvasDataset';
import { KNOWLEDGE_FILES } from './knowledgeNotes';
import { removeOutputFile, saveOutputFile } from './outputFiles';
import type { OutputAttachment } from './types';

export type SaveDataset = (update: (dataset: CanvasDataset) => void) => Promise<boolean>;
export const tableFiles = '.xlsx,.csv,.tsv,.json';

export function pastedDatasetSource(raw:string): CanvasDatasetSource {
  const url = !/\s/.test(raw.trim()) && datasetUrl(raw.trim());
  const id = crypto.randomUUID();
  if (url) return {id,kind:'link',url};
  if (raw.includes('\t') && /[\r\n]/.test(raw)) {
    structuredSample(raw,'tsv');
    return {id,kind:'structured',format:'tsv',text:raw};
  }
  if (!raw.trim() || raw.length > MAX_DATASET_TEXT) throw Error('请粘贴 10 万字以内的内容。');
  return {id,kind:'text',text:raw};
}

export async function importDatasetFiles(files:File[],save:SaveDataset,replacing?:CanvasDatasetSource, mode:'auto'|'file'|'table'='auto') {
  const added:CanvasDatasetSource[]=[];
  const attachments:OutputAttachment[]=[];
  try {
    for (const file of files) {
      const ext=file.name.split('.').at(-1)?.toLowerCase();
      const id=replacing?.id ?? crypto.randomUUID();
      if (mode==='table' && !['csv','tsv','json','xlsx'].includes(ext ?? ''))
        throw Error('请选择 .xlsx、CSV、TSV 或 JSON 文件。旧版 .xls 可另存为 .xlsx 后导入。');
      if (mode!=='file' && (ext==='csv' || ext==='tsv' || ext==='json')) {
        if (file.size > MAX_DATASET_TEXT*4) throw Error('表格超过 10 万字，请拆分后导入。');
        const data = new Uint8Array(await file.arrayBuffer());
        const encoding = data[0]===0xff && data[1]===0xfe ? 'utf-16le' : data[0]===0xfe && data[1]===0xff ? 'utf-16be' : 'utf-8';
        let text:string;
        try { text = new TextDecoder(encoding,{fatal:true}).decode(data); }
        catch { throw Error(file.name+' 不是有效的 UTF 文本，请从表格软件另存为 UTF-8 CSV 后导入。'); }
        structuredSample(text,ext);
        added.push({id,kind:'structured',format:ext,text,fileName:file.name});
      } else {
        if (mode!=='file' && ext==='xls') throw Error('旧版 .xls 请另存为 .xlsx 或 CSV 后导入。');
        let sheets;
        if (mode!=='file' && ext==='xlsx') {
          if (file.size > 20*1024*1024) throw Error('Excel 文件超过 20 MB，请拆分后导入。');
          const { readDatasetWorkbook }=await import('../../desktop/app/office-preview.mjs');
          sheets = readDatasetWorkbook(new Uint8Array(await file.arrayBuffer()));
        }
        const attachment=await saveOutputFile(KNOWLEDGE_FILES,file);
        attachments.push(attachment);
        added.push({id,kind:'file',file:attachment,...(sheets && {sheets})});
      }
    }
    if (!await save(dataset=>applyDatasetSources(dataset,added,replacing))) throw Error('保存数据来源失败，请重试。');
  } catch(error) {
    await Promise.allSettled(attachments.map(a=>removeOutputFile(KNOWLEDGE_FILES,a.id)));
    throw error;
  }
}
