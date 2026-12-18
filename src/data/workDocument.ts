import {hashText} from './contentHash';
import {usedKnowledgeFiles} from './deleteKnowledgeNote';
import {KNOWLEDGE_FILES} from './knowledgeNotes';
import {readKnowledge,saveNoteTodoOutcome} from './knowledgeStore';
import type {NoteTodo} from './noteTodos';
import {removeOutputFile,saveOutputFile} from './outputFiles';
import {draftRevision,outcomeDraftKey,withOutcomeLock} from './scheduleOutcomeDraft';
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

export function canFileReport(todo:NoteTodo,projectId:string){
  return !!todo.completedAt&&(!todo.followup||!!todo.followup.receivedAt)&&
    (!todo.outcome?.projectId||todo.outcome.projectId===projectId);
}

// Filing is explicit. A report never completes a reminder, receives a
// follow-up, changes the assigned project or replaces an earlier document.
export async function fileWorkReport(noteId:string,projectId:string,target:NoteTodo,filename:string,html:string){
  const key=outcomeDraftKey('note:'+noteId+':'+target.id);
  return withOutcomeLock(key,async()=>{
    if(draftRevision(key)!==null)throw Error('这条日程还有未保存的结果，请先在首页处理草稿。');
    const note=(await readKnowledge()).notes.find(n=>n.id===noteId&&!n.archivedAt);
    const todo=note?.todos?.find(t=>t.id===target.id);
    if(!todo||!canFileReport(todo,projectId))throw Error('日程已更新，请重新选择。');
    const digest=hashText(html);
    if(todo.outcome?.files?.some(file=>file.sha256===digest))return '这版网页已在成果库中。';
    if((todo.outcome?.at??null)!==(target.outcome?.at??null))throw Error('日程结果已变化，请重新选择。');
    const file=await saveOutputFile(KNOWLEDGE_FILES,new File([html],filename,{type:'text/html'}));
    try{
      if(file.sha256&&file.sha256!==digest)throw Error('网页内容有变化，请重新生成。');
      await saveNoteTodoOutcome(noteId,todo.id,{
        appendToCompleted:target,expectedAt:todo.outcome?.at??null,
        appendFiles:[{...file,sha256:digest}],text:todo.outcome?.text??'',url:todo.outcome?.url??'',
      });
    }catch(reason){
      // A lost acknowledgement may still have committed the new file.
      const latest=await readKnowledge();
      if(latest.notes.find(n=>n.id===noteId)?.todos?.find(t=>t.id===target.id)?.outcome?.files?.some(f=>f.id===file.id))
        return '已存入成果库。';
      if(!usedKnowledgeFiles(latest).has(file.id))await removeOutputFile(KNOWLEDGE_FILES,file.id);
      throw reason;
    }
    return '已存入成果库。';
  });
}
