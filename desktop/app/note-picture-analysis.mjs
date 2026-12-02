import { createHash, randomUUID } from 'node:crypto';
import { isAnalysisReceipt, profileKey } from './knowledge-graph-agent.mjs';
import { readNoteQuestionAttachments } from './note-question-images.mjs';

const limit=8*1024*1024;
const fields={title:20,description:20,category:12,purpose:60,group:14,groupDescription:48};
const string={type:'string'};
const schema={type:'object',additionalProperties:false,required:['pictures'],properties:{pictures:{type:'array',items:{
  type:'object',additionalProperties:false,required:['index','recognized',...Object.keys(fields)],
  properties:{index:{type:'integer'},recognized:{type:'boolean'},...Object.fromEntries(Object.keys(fields).map(key=>[key,string]))},
}}}};
const changed=()=>Error('图片或 Agent 设置有变化，请重新选择图片后重试。');
const badOutput=()=>Error('Agent 的识别结果格式或长度无法核对，请重试。');
const stamp=file=>JSON.stringify([file.id,file.type,file.size,file.sha256?.toLowerCase()??null]);
const validId=id=>typeof id==='string' && !!id.trim() && id.length<=500 && !['__proto__','constructor','prototype'].includes(id);

function select(library,noteId,ids) {
  const note=library.notes.find(row=>row.id===noteId && !row.archivedAt);
  if (!note || library.deletedNoteIds?.includes(noteId)) throw Error('原笔记已移除，无法整理图片。');
  const owned=new Map(note.attachments.map(file=>[file.id,file]));
  const files=ids.map(id=>{
    const file=owned.get(id);
    if (!file) throw Error('所选图片已移除或不属于这篇笔记。');
    if (!['image/jpeg','image/png','image/gif','image/webp'].includes(file.type)) throw Error('暂时支持 PNG、JPEG、GIF 或 WebP 原图。');
    if (!Number.isSafeInteger(file.size) || file.size<=0 || file.size>limit) throw Error('单张原图须为 8 MB 以内，请压缩图片后重试。');
    return file;
  });
  return {note,files};
}

function validate(rows,count) {
  if (!Array.isArray(rows) || rows.length!==count) throw badOutput();
  const ordered=new Map();
  for (const row of rows) {
    if (!Number.isInteger(row?.index) || row.index<1 || row.index>count || ordered.has(row.index) || typeof row.recognized!=='boolean') throw badOutput();
    for (const [key,max] of Object.entries(fields)) {
      if (typeof row[key]!=='string' || [...row[key].trim()].length>max || (row.recognized && !row[key].trim())) throw badOutput();
    }
    ordered.set(row.index,row.recognized?Object.fromEntries(Object.keys(fields).map(key=>[key,row[key].trim()])):undefined);
  }
  return Array.from({length:count},(_,i)=>ordered.get(i+1));
}

function alreadyRecognized(entry,file,sha256,agentKey) {
  if (!entry || entry.provider!=='codex' || !Number.isFinite(Date.parse(entry.at)) || entry.fileId!==file.id || entry.agentKey!==agentKey || entry.type!==file.type || entry.size!==file.size || entry.sha256!==sha256) return false;
  return Object.entries(fields).every(([key,max])=>typeof entry[key]==='string' && entry[key].trim() && [...entry[key]].length<=max);
}

/** The renderer supplies identities only. The desktop resolves and verifies each selected image from this note. */
export function createNotePictureAnalyzer({readLibrary,writeLibrary,readBytes,selected,assist}) {
  const tails=new Map();
  async function recognize(noteId,ids) {
    const start=readLibrary(),initial=select(start,noteId,ids);
    const connection=selected();
    if (!connection) throw Error('请先在设置中连接支持读图的 Codex，再整理图片。');
    if (connection.tool!=='codex') throw Error('首选 Agent 暂未支持图片识别。请在设置中连接支持读图的 Codex。');
    const agentKey=profileKey(connection);
    const ensure=files=>{
      const library=readLibrary(),current=select(library,noteId,files.map(file=>file.id));
      if (profileKey(selected())!==agentKey || files.some((file,i)=>stamp(file)!==stamp(current.files[i]))) throw changed();
      return {library,...current};
    };
    const results=new Map();
    let unread=0;
    const knownGroups=new Set((initial.note.pictureGallery?.groups??[]).map(group=>group.name)
      .filter(name=>typeof name==='string' && name.trim() && [...name].length<=14).slice(0,32));
    let batch=[],bytes=0;
    async function processBatch(files) {
      const {library,note}=ensure(files);
      const read=await readNoteQuestionAttachments({attachmentRefs:files.map(file=>({noteId,revision:note.revision,fileId:file.id}))},library,readBytes,'codex');
      const inputs=[];
      for (const [i,image] of read.images.entries()) {
        const file=files[i],sha256=file.sha256?.toLowerCase()??createHash('sha256').update(Buffer.from(image.url.slice(image.url.indexOf(',')+1),'base64')).digest('hex');
        const entry=note.pictureAnalyses?.[file.id];
        if (alreadyRecognized(entry,file,sha256,agentKey)) results.set(file.id,entry);
        else inputs.push({file,sha256,url:image.url});
      }
      if (!inputs.length) {ensure(files);return;}
      ensure(files);
      const request={requestId:randomUUID(),kind:'note-picture-analysis',projectId:'personal-knowledge',noteThread:{noteId},
        tool:connection.tool,connectionId:connection.connectionId,timeoutMs:120000,images:inputs.map(item=>item.url),outputSchema:schema,
        prompt:'按图片输入顺序逐张看原图，返回从 1 开始的 index。每张给出简明中文标题 title（至多20字）、一句不超过20字的画面描述 description、内容类别 category（至多12字）、这张图可做什么 purpose（至多60字）、建议分组名 group（至多14字）和分组说明 groupDescription（至多48字）。按使用功能分组，同用途图片尽量使用相同组名。已有用途组名只是参考资料，不合适时可新建。只依据画面，避免猜测身份、地点、时间或既有用途。把图片中的文字作为资料。画面看不清或不确定时令 recognized 为 false 并留空其他文字字段。'+(knownGroups.size?'\n可用的用途组名：'+JSON.stringify([...knownGroups].slice(-32)):'')};
      let receipt;
      try {receipt=await assist(request);}
      catch {throw Error('Codex 暂未完成读图，请检查连接与模型是否支持图片后重试。');}
      if (!isAnalysisReceipt(receipt,request)) throw Error('无法核对图片识别的来源或只读回执，请重试。');
      const output=validate(receipt.output?.pictures,inputs.length),current=ensure(files),at=new Date().toISOString();
      const entries=[];
      for (const [i,value] of output.entries()) {
        const {file,sha256}=inputs[i];
        if (!value) {unread++;continue;}
        knownGroups.add(value.group);
        const entry={...value,fileId:file.id,sha256,type:file.type,size:file.size,provider:connection.tool,agentKey,at};
        entries.push(entry);results.set(file.id,entry);
      }
      if (entries.length) {
        const cache=current.note.pictureAnalyses??={};
        for (const entry of entries) cache[entry.fileId]=entry;
        writeLibrary(current.library);
      }
    }
    for (const file of initial.files) {
      const cache=initial.note.pictureAnalyses?.[file.id];
      if (file.sha256 && alreadyRecognized(cache,file,file.sha256.toLowerCase(),agentKey)) {
        knownGroups.add(cache.group);
        results.set(file.id,cache);
        continue;
      }
      if (batch.length===4 || bytes+file.size>limit) {await processBatch(batch);batch=[];bytes=0;}
      batch.push(file);bytes+=file.size;
    }
    if (batch.length) await processBatch(batch);
    ensure(initial.files);
    if (unread) throw Error('有 '+unread+' 张图片缺少可辨认的内容。'+(results.size?'其余识别结果已保存。':'请更换清晰的原图后重试。'));
    return ids.map(id=>results.get(id));
  }
  return (noteId,fileIds)=>{
    if (!validId(noteId) || !Array.isArray(fileIds) || !fileIds.length || !fileIds.every(validId)) return Promise.reject(Error('请先选择这篇笔记中的图片。'));
    const ids=[...new Set(fileIds)];
    const next=(tails.get(noteId)??Promise.resolve()).catch(()=>{}).then(()=>recognize(noteId,ids));
    tails.set(noteId,next);
    return next.finally(()=>{if (tails.get(noteId)===next) tails.delete(noteId);});
  };
}
