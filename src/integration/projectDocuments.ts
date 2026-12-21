import {desktopHost} from './desktop';

export type ProjectDocument = {
  projectId?: string;
  title: string;
  format: 'html'|'md'|'csv'|'json';
  text: string;
};

export async function saveProjectDocument(documentFile: ProjectDocument): Promise<string> {
  const host = desktopHost();
  if (host?.saveProjectDocument) {
    try { return await host.saveProjectDocument(documentFile); }
    catch (error) {
      throw Error(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : '未能保存文件。');
    }
  }
  // A failed desktop save must never turn into a browser download.
  if (location.protocol === 'quandeck:') throw Error('请更新 QuanDeck 后再保存文件。');
  const {title,format,text} = documentFile;
  const mime = format === 'json' ? 'application/json' : 'text/' + (format === 'md' ? 'markdown' : format);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text],{type:mime+';charset=utf-8'}));
  link.download = title.replace(/[\\/:*?"<>|\r\n]/g,'-') + '.' + format;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),45000);
  return '';
}
