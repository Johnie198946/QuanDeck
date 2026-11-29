import { desktopHost } from '../integration/desktop';
import { methodBoards } from './methodBoards';
import { KNOWLEDGE_FILES, type KnowledgeLibrary } from './knowledgeNotes';
import { readOutputBlob, saveOutputFile } from './outputFiles';
import type { InspirationBoard } from './inspirationCanvas';
import type { OutputAttachment } from './types';

export interface CanvasScope { boardId: string; template: boolean; nodeIds: string[] }
export function visibleCanvasScope(board: InspirationBoard, id: string, template: boolean, nodeIds: string[]) {
  const selected = new Set(nodeIds);
  return board.nodes.some(node => selected.has(node.noteId) && (node.dataset || node.methodCall || node.resultCard)) ||
    board.links.some(link => link.conditions?.length && selected.has(link.from) && selected.has(link.to))
    ? {boardId:id, template, nodeIds} : undefined;
}

/** Resolve only the selected components and explicitly linked notes at send time. */
export function canvasTaskMaterials(library: KnowledgeLibrary, scopes: CanvasScope[]) {
  const files = new Map<string, {owner: string; file: OutputAttachment}>();
  const notes = new Map(library.notes.map(note => [note.id, note]));
  const boards = methodBoards(library);
  const linkedNotes = new Map<string, {title:string; revision:number; body:string; files:string[]}>();
  const attach = (owner: string, file: OutputAttachment) => {
    files.set(file.id, {owner,file});
    return file.id;
  };
  const includeNote = (id: string) => {
    if (linkedNotes.has(id)) return;
    const note = notes.get(id);
    if (!note || note.archivedAt) throw Error('画布关联的笔记已移除，请重新选择');
    linkedNotes.set(id, {title:note.title, revision:note.revision, body:note.body,
      files:note.attachments.map(file => attach(id,file))});
  };
  const selected = scopes.map(scope => {
    const entry = (scope.template ? library.methodTemplates : boards)?.find(item => item.id === scope.boardId);
    if (!entry) throw Error('选中的画布或方法模板已删除，请重新选择');
    const ids = new Set(scope.nodeIds);
    const nodes = entry.board.nodes.filter(node => ids.has(node.noteId)).map(node => {
      if (!node.idea && notes.has(node.noteId)) includeNote(node.noteId);
      const sources = node.dataset?.sources.map(source => {
        if (source.kind === 'file') return {kind:'file', id:attach(node.noteId,source.file), name:source.file.name};
        if (source.kind !== 'note') return source;
        includeNote(source.noteId);
        return source;
      });
      const ref = node.idea?.reference;
      return {id:node.noteId, title:node.displayTitle || node.idea?.title || notes.get(node.noteId)?.title,
        idea:node.idea?.detail, contract:node.idea?.method, parameters:node.configuration, sources, method:node.methodCall, resultCard:node.resultCard,
        reference:ref && ('file' in ref ? {file:attach(node.noteId,ref.file)} : ref)};
    });
    if (nodes.length !== ids.size) throw Error('选中的方法节点已变化，请重新选择');
    return {title:entry.title, nodes, links:entry.board.links.filter(edge => ids.has(edge.from) && ids.has(edge.to))
      .map(({from,to,label,detail,conditions}) => ({from,to,read:label,details:detail,...(conditions?.length && {conditions})}))};
  });
  return {selected, linkedNotes:Object.fromEntries(linkedNotes), files:[...files.values()]};
}

export async function deliverCanvasMaterials(projectId: string, library: KnowledgeLibrary, scopes: CanvasScope[]) {
  if (!scopes.length) return [];
  const {selected,linkedNotes,files} = canvasTaskMaterials(library,scopes);
  const host = desktopHost();
  const copies: OutputAttachment[] = [];
  const fileIndex: {sourceId:string; taskFileId:string; name:string}[] = [];
  for (const {owner,file} of files) {
    let copy: OutputAttachment;
    if (host) {
      if (!host.copyCanvasFile) throw Error('请更新桌面版以发送画布文件');
      copy = await host.copyCanvasFile(owner,file.id,projectId);
    } else {
      const blob = await readOutputBlob(KNOWLEDGE_FILES,file.id);
      if (blob.size !== file.size) throw Error('画布附件大小已变化：'+file.name);
      copy = await saveOutputFile(projectId,new File([blob],file.name,{type:file.type}),true);
    }
    copies.push(copy);
    fileIndex.push({sourceId:file.id, taskFileId:copy.id, name:file.name});
  }
  const content = JSON.stringify({workflow:selected, notes:linkedNotes, files:fileIndex},null,2);
  const manifest = new File([content],'画布输入.json',{type:'application/json'});
  return [await saveOutputFile(projectId,manifest,true),...copies];
}
