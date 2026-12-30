import type {WorkDocument} from './projections/noteWork';
import {desktopHost} from '../integration/desktop';

export async function readWorkDocument(file:WorkDocument,preview=desktopHost()?.previewRunAttachment) {
  if(!preview)throw Error('请在桌面客户端选用原件正文。');
  if(!/\.(md|txt)$/i.test(file.path))throw Error('请选用 Markdown 或纯文本文件。');
  const data=await preview(file.runId,file.path).catch(()=>{throw Error('无法读取这份原件，请检查文件或改用回复。');});
  if(data.kind!=='text'||!data.text.trim()||data.truncated||data.text.includes('\u0000'))
    throw Error('未能读取完整正文，请打开原件检查。');
  return data.text;
}
