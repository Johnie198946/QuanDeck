import { localValues } from '../integration/protectedStorage';
import { removeTodoRows } from './taskTodoDeletion';
import { collectMapPhoto } from './maps/tripCoverPhotos';
import { applyNoteAction } from './noteActions';
import { outcomeDraftKey, outcomeDraftKeysForNote, readOutcomeDraft } from './scheduleOutcomeDraft';
import type { OutputAttachment } from './types';
import { validateTaskAttachments } from './taskAttachments';
import { checkProgressCorrection, checkProgressMove, type ProgressMove, type ProgressWrite, withdrawProgress, type ClosingProgress, appendScheduleProgress, relatedScheduleIds } from './scheduleProgress';
import { matchesDayEnd, resolveNoteTodoDue } from './noteTodoDue';
import { canFilePersonalProgress, outcomeUrl, todoLineText, type NoteTodo, validAssociation, sameAssociation, type ScheduleAssociation } from './noteTodos';
import { checkSlot, checkScheduleEdit, type ScheduleEdit } from './scheduleEdit';
import { instant } from './timeline';
import { desktopHost } from '../integration/desktop';
import { checkNoteDeletions, eraseKnowledgeNote, unreferencedNoteFiles, generatedAndOutcomeFileIds } from './deleteKnowledgeNote';
import { removeOutputFile } from './outputFiles';
import { emptyKnowledge, KNOWLEDGE_FILES, KNOWLEDGE_STORAGE_KEY, locateSelection, parseKnowledge, updateNote, type NoteSelection, type NoteRecord, type ReceiptClipSource, type KnowledgeNote, type KnowledgeLibrary } from './knowledgeNotes';

const changed = 'quandeck:personal-knowledge';
let mutationTail: Promise<void> = Promise.resolve();

export function markNoteReceiptsRead(noteId:string,ids:string[]){
  return mutateKnowledge(library=>{
    const note=library.notes.find(n=>n.id===noteId);
    if(note)note.readReceiptIds=[...new Set([...(note.readReceiptIds??[]),...ids])];
  });
}

export async function readKnowledge() {
  const host = desktopHost();
  if (host?.readKnowledge) return parseKnowledge(await host.readKnowledge());
  if (!globalThis.localStorage) return emptyKnowledge();
  return parseKnowledge(localValues.getItem(KNOWLEDGE_STORAGE_KEY));
}

/** Keep the chosen paragraph as dated evidence. Later note edits do not rewrite the quote. */
export async function fileNoteQuote(projectId: string, noteId: string, lineIndex: number, expectedText: string) {
  const id = crypto.randomUUID(), at = new Date().toISOString();
  await mutateKnowledge(library => {
    const note = library.notes.find(item => item.id === noteId);
    const rawLine = note?.body.split('\n')[lineIndex];
    if (!note || !projectId || !expectedText.trim() || !Number.isSafeInteger(lineIndex) || lineIndex < 0 ||
        rawLine === undefined || todoLineText(rawLine) !== expectedText)
      throw new Error('这段原文刚有变化，请重新选择');
    const quotes = note.projectQuotes ??= [];
    if (!quotes.some(q => q.projectId === projectId && q.lineIndex === lineIndex && q.text === expectedText))
      quotes.push({ id, projectId, lineIndex, text: expectedText, markdown: rawLine === expectedText ? undefined : rawLine, at });
  },noteId);
  collectMapPhoto(expectedText);
}

type CollectionProject = { id: string; name: string };

export async function collectNoteSelection(target: CollectionProject | CollectionProject[], noteId:string, selection:NoteSelection, label:string) {
  const projects = [...new Map((Array.isArray(target) ? target : [target]).map(project => [project.id, project])).values()];
  if (!projects.length || projects.some(project => !project.id)) throw Error('请选择有效的项目。');
  const createdAt = new Date().toISOString();
  const entries = projects.map(project => ({id:crypto.randomUUID(), project:{id:project.id, name:project.name}}));
  const saved=await mutateKnowledge(library => {
    const note = library.notes.find(item => item.id === noteId && !item.archivedAt);
    if (!note || !selection.quote.trim() || locateSelection(note.body,selection) === undefined)
      throw Error('这段原文刚有变化，请重新选择。');
    const title = label.trim().split('\n')[0].slice(0,100);
    const fileIds = new Set([...selection.quote.matchAll(/!?\[[^\]\n]*\]\(attachment:([\w-]+)\)/gu)].map(match => match[1]));
    const attachments = note.attachments.filter(file => fileIds.has(file.id));
    for (const entry of entries) {
      const existingQuote = note.projectQuotes?.some(quote => quote.projectId === entry.project.id && (quote.markdown || quote.text) === selection.quote);
      if (existingQuote || note.records?.some(record => record.project?.id === entry.project.id && record.body === selection.quote && record.title === title)) continue;
      (note.records ??= []).unshift({...entry, createdAt, title, body:selection.quote, selection, ...(attachments.length && {attachments})});
    }
  },noteId);
  collectMapPhoto(selection.quote);
  return saved;
}

/** Persist the selected public reply alongside its originating note. Reply offsets belong to the
 * rendered receipt, never to the editable body of the note. */
export async function collectReceiptSelection(targets:CollectionProject[], noteId:string, source:ReceiptClipSource, body:string, tripMap?:NoteRecord['tripMap']) {
  if (!targets.length || targets.some(project=>!project.id) || !source.quote.trim() || !body.trim())
    throw Error('请选择要收藏的内容和项目。');
  const projects = targets.map(project=>({project:{id:project.id,name:project.name},id:crypto.randomUUID()}));
  const createdAt=new Date().toISOString(), title=source.quote.split('\n')[0].trim().slice(0,100);
  const saved=await mutateKnowledge(library=>{
    const note=library.notes.find(note=>note.id===noteId && !note.archivedAt);
    if (!note) throw Error('来源笔记已移除，请重新打开。');
    const records=note.records??=[];
    for (const entry of projects) {
      if (records.some(record=>record.project?.id===entry.project.id && record.receiptSource?.receiptId===source.receiptId &&
        record.receiptSource.offset===source.offset && record.receiptSource.quote===source.quote)) continue;
      records.unshift({...entry, createdAt, title, body, receiptSource:source,...(tripMap && {tripMap})});
    }
  },noteId);
  collectMapPhoto(body,tripMap);
  return saved;
}

export async function unfileNoteQuote(noteId: string, filingId: string) {
  await mutateKnowledge(library => {
    const note = library.notes.find(item => item.id === noteId);
    if (note?.projectQuotes) note.projectQuotes = note.projectQuotes.filter(q => q.id !== filingId);
  },noteId);
}

export function onKnowledgeChange(handler: () => void) {
  const storage = (event: StorageEvent) => { if (event.key === null || event.key === KNOWLEDGE_STORAGE_KEY) handler(); };
  const offDesktop = desktopHost()?.onKnowledgeChange?.(handler);
  window.addEventListener(changed, handler);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(changed, handler);
    window.removeEventListener('storage', storage);
    offDesktop?.();
  };
}

// Note-owned metadata can change without a new body revision. Receipts and
// reminders live outside this edit timestamp, as does simply opening the note.
export function mutateKnowledge(
  mutate: (library: KnowledgeLibrary) => void, modifiedNoteId?: string, reason?: 'manual-graph-links'|{mapSave:string;passive?:boolean},
): Promise<KnowledgeLibrary> {
  const persist = async () => {
    const host = desktopHost();
    if (host && (!host.readKnowledge || !host.compareKnowledge)) throw new Error('桌面版暂未提供笔记存储');
    for (let attempt = 0; attempt < 4; attempt++) {
      const before = host?.readKnowledge ? await host.readKnowledge() : localValues.getItem(KNOWLEDGE_STORAGE_KEY);
      const library = parseKnowledge(before, 'edit');
      const previousDeletions = library.deletedNoteIds?.slice();
      const previousManagedFiles=library.notes.flatMap(generatedAndOutcomeFileIds);
      const edited=modifiedNoteId ? library.notes.find(note=>note.id===modifiedNoteId) : undefined;
      const details=()=>edited && JSON.stringify([edited.todos ?? [], edited.projectQuotes ?? [], edited.records ?? [], edited.expansions, edited.coverId, edited.noteDate, edited.receiptEdits, edited.ideaFlow]);
      const previousDetails=details();
      mutate(library);
      checkNoteDeletions(library, previousDeletions);
      if (edited && details()!==previousDetails) edited.updatedAt=new Date().toISOString();
      if (previousManagedFiles.length) {
        const retained=new Set(library.notes.flatMap(generatedAndOutcomeFileIds));
        const removed=previousManagedFiles.filter(id=>!retained.has(id));
        if (removed.length) library.orphanedNoteFiles=[...new Set([...(library.orphanedNoteFiles ?? []),...removed])];
      }
      const payload = JSON.stringify(library);
      if (host?.compareKnowledge) {
        if (!await host.compareKnowledge(before, payload, reason)) continue;
      } else {
        localValues.setItem(KNOWLEDGE_STORAGE_KEY, payload);
      }
      // The desktop broadcasts a successful compare to every window, including
      // this one. A second local event invalidates the same in-flight IPC read.
      if (!host?.onKnowledgeChange) window.dispatchEvent(new Event(changed));
      return library;
    }
    throw new Error('笔记刚从另一个窗口更新，请重试');
  };
  const task = mutationTail.then(async () => {
    const locks = !desktopHost() && globalThis.navigator?.locks;
    return locks ? await locks.request(KNOWLEDGE_STORAGE_KEY, persist) : await persist();
  });
  mutationTail = task.then(() => {}, () => {});
  return task;
}

/** Reapply only the edits made in this picker against the latest library on every CAS retry. */
// Bookmarking is a library preference. It must not change text revisions,
// the time of the author's last edit or the order of the recent list.
export function setLibraryFavorite(noteId:string,marked:boolean) {
  return mutateKnowledge(library=>{
    const note=library.notes.find(v=>v.id===noteId);
    if(!note||library.deletedNoteIds?.includes(noteId))throw Error('这篇笔记已不在笔记库中');
    if(marked)note.libraryStarred=true;
    else delete note.libraryStarred;
  });
}

export function saveNoteGraphLinks(rootId: string, initialIds: readonly string[], selectedIds: readonly string[]) {
  const initial = new Set(initialIds);
  const selected = new Set(selectedIds);
  const additions = [...selected].filter(id => !initial.has(id));
  const removals = new Set([...initial].filter(id => !selected.has(id)));
  return mutateKnowledge(library => {
    const available = new Set(library.notes.filter(note => !note.archivedAt).map(note => note.id));
    if (!available.has(rootId)) throw new Error('这篇笔记已删除或归档，请重新选择');
    if (selected.has(rootId)) throw new Error('请选择其他笔记进行关联');
    if (additions.some(id => !available.has(id))) throw new Error('有选中的笔记已删除或归档，请重新选择');

    const retained = (library.manualGraphLinks ?? []).filter(([a, b]) =>
      !(a === rootId && removals.has(b)) && !(b === rootId && removals.has(a)));
    const linked = new Set<string>();
    for (const [a, b] of retained) {
      if (a === rootId) linked.add(b);
      if (b === rootId) linked.add(a);
    }
    for (const id of additions) {
      if (!linked.has(id)) retained.push(rootId < id ? [rootId, id] : [id, rootId]);
    }
    if (retained.length) library.manualGraphLinks = retained;
    else delete library.manualGraphLinks;
  }, undefined, 'manual-graph-links');
}

export async function createNoteTodo(text:string,lineIndex:number):Promise<NoteTodo> {
  const now = new Date();
  const dueAt = await desktopHost()?.resolveNoteTodoDue?.(text) ?? resolveNoteTodoDue(text, now);
  const createdAt=now.toISOString();
  return {id:crypto.randomUUID(),text,lineIndex,dueAt,createdAt,...(matchesDayEnd(text,createdAt,dueAt) && {dayEnd:true})};
}

export async function addNoteTodo(noteId: string, lineIndex: number, expectedBody: string, replaceArchivedId?:string): Promise<NoteTodo> {
  const line = expectedBody.split('\n')[lineIndex];
  const text = line === undefined ? '' : todoLineText(line);
  if (!Number.isSafeInteger(lineIndex) || !text) throw new Error('请先在这行写下待办内容');
  const candidate = await createNoteTodo(text,lineIndex);
  const library = await mutateKnowledge(library => {
    const note = library.notes.find(item => item.id === noteId);
    if (!note || note.body !== expectedBody) throw new Error('笔记刚有改动，请在最新的一行添加待办');
    const todos = note.todos ??= [];
    const existing=todos.find(todo=>!todo.follows&&todo.lineIndex===lineIndex);
    if(!existing)todos.push(candidate);
    else if(replaceArchivedId&&existing.id===replaceArchivedId){
      // New assignment, same note evidence. Never revive the discarded project task.
      Object.assign(existing,candidate);
      delete existing.completedAt;
      delete existing.scheduleTitle;
      if(candidate.dayEnd===undefined)delete existing.dayEnd;
      for(const child of todos)if(child.follows?.parentId===replaceArchivedId)child.follows.parentId=candidate.id;
    }
  },noteId);
  const saved=library.notes.find(item=>item.id===noteId)!.todos!.find(todo=>!todo.follows&&todo.lineIndex===lineIndex)!;
  if(replaceArchivedId&&saved.id===candidate.id){
    for(const prefix of ['note:','followup:']){
      const key=(id:string)=>prefix+noteId+':'+id;
      const drafts=(id:string)=>[outcomeDraftKey(key(id),prefix==='note:'?'record':'receive'),'quandeck.agenda-progress-draft.v1.'+key(id)];
      const destinations=drafts(saved.id);
      drafts(replaceArchivedId).forEach((from,index)=>{
        const draft=localValues.getItem(from);
        if(draft&&!localValues.getItem(destinations[index])){
          localValues.setItem(destinations[index],draft);
          localStorage.removeItem(from);
        }
      });
    }
  }
  return saved;
}

export async function editScheduleTodo(noteId: string, todoId: string, edit: ScheduleEdit, link?:{
  expected?:ScheduleAssociation;association?:ScheduleAssociation;expectedProgress?:NoteTodo['progress'];
}) {
  await mutateKnowledge(library => {
    const note=library.notes.find(note=>note.id===noteId&&!note.archivedAt);
    const todo=note?.todos?.find(item=>item.id===todoId);
    if (!todo) throw Error('原笔记中的这条待办已移除');
    if(link){
      // A stale form must never share a record that was not in its preview.
      if((todo.progress?.length||link.expectedProgress)&&(!link.association||!canFilePersonalProgress(todo)||
        JSON.stringify(todo.progress)!==JSON.stringify(link.expectedProgress)))
        throw Error('日程进展或归属已变化，请重新打开后核对。');
      if(!sameAssociation(todo.association,link.expected)||todo.completedAt||todo.follows||todo.outcome||
        link.association&&!validAssociation(link.association))throw Error('日程或归属已变化，请重新选择。');
      if(!sameAssociation(todo.association,link.association))todo.associationRevision=(todo.associationRevision??0)+1;
      if(link.association)todo.association=link.association;
      else delete todo.association;
    }
    const originalTitle = todo.text;
    checkScheduleEdit(edit, todo.scheduleTitle ?? originalTitle, Date.parse(todo.dueAt),todo.reservedMinutes);
    if(edit.reservation)todo.reservedMinutes=edit.reservation.minutes;
    if(edit.dayEnd)delete todo.reservedMinutes;
    if (edit.title === originalTitle) delete todo.scheduleTitle;
    else todo.scheduleTitle = edit.title;
    if (edit.timeChanged) {
      todo.dueAt = new Date(edit.at).toISOString();
      todo.dayEnd = edit.dayEnd;
    }
  }, noteId);
}

export async function addNoteTodoProgress(noteId: string, todoId: string, id: string, text: string, move?: ProgressMove, write?:ProgressWrite): Promise<void> {
  await mutateKnowledge(library => {
    const todo = library.notes.find(note => note.id === noteId)?.todos?.find(item => item.id === todoId);
    if (!todo) throw new Error('原笔记中的这条待办已移除');
    if (move?.correctsProgressId !== undefined) checkProgressCorrection(todo.progress, move, Date.parse(todo.dueAt), id);
    const previous = todo.progress?.find(p => p.id === id);
    if(write&&(!previous||write.withdraw)){
      if(library.notes.find(n=>n.id===noteId)?.archivedAt ||
        write.expectedOpenTitle!==undefined&&(!!todo.completedAt||write.expectedOpenTitle!==(todo.scheduleTitle??todo.text)) ||
        write.expectedAt!==undefined&&write.expectedAt!==Date.parse(todo.dueAt) ||
        write.expectedAssociation!==undefined&&!sameAssociation(todo.association,write.expectedAssociation??undefined))
        throw Error('日程或归属已变化，请重新选择。');
      if(write.withdraw)return withdrawProgress(todo,id,text,write,!!todo.completedAt||!!todo.followup||
        !!library.notes.find(n=>n.id===noteId)?.todos?.some(t=>t.follows?.parentId===todo.id&&t.follows.progressId===id));
    }
    const record = appendScheduleProgress(todo, id, text, move?.fromSaved?undefined:write);
    if (move && (!previous || (move.fromSaved && !record.scheduledFor && !record.keptTime))) {
      if (todo.completedAt) throw Error('这条日程已完成');
      if (move.fromSaved && todo.progress?.at(-1)?.id !== id) throw Error('已有更新的进展，请核对后改期');
      checkProgressMove(move, Date.parse(todo.dueAt));
      todo.dueAt = record.scheduledFor = move.dueAt;
      todo.dayEnd = matchesDayEnd(record.text,record.at,move.dueAt);
      if (move.correctsProgressId) record.correctsProgressId = move.correctsProgressId;
    } else if (!move && !previous) record.keptTime = true;
  },noteId);
}

export async function removeNoteTodo(noteId: string, todoId: string): Promise<void> {
  let draftKeys: string[] = [];
  await mutateKnowledge(library => {
    const note = library.notes.find(item => item.id === noteId);
    if (!note?.todos) return;
    const remove = relatedScheduleIds(note.todos, [todoId]);
    draftKeys = outcomeDraftKeysForNote(noteId,remove);
    const files = draftKeys.flatMap(k=>readOutcomeDraft(k)?.files.map(f=>f.id) ?? []);
    if (files.length) library.orphanedNoteFiles = [...new Set([...(library.orphanedNoteFiles ?? []),...files])];
    removeTodoRows(library, note, remove);
  },noteId);
  draftKeys.forEach(key=>localStorage.removeItem(key));
}

type TodoOutcomeEdit = { appendToCompleted?: NoteTodo; progress?: ClosingProgress; appendFiles?: OutputAttachment[]; expectedAt?: string | null; text: string; url: string; projectId?: string; purpose?: string; finish?: boolean };

export async function saveNoteTodoOutcome(noteId: string, todoId: string, edit: TodoOutcomeEdit) {
  const at = new Date().toISOString();
  const text = edit.text.trim(), url = edit.url.trim() ? outcomeUrl(edit.url.trim()) : undefined;
  if (text.length > 2000 || edit.url.length > 2048 || (edit.url.trim() && !url)) throw Error('请检查结果和网页链接');
  if ((edit.projectId?.length ?? 0) > 256 || (edit.purpose?.length ?? 0) > 240) throw Error('项目或用途太长');
  await mutateKnowledge(library => {
    const note = library.notes.find(note => note.id === noteId);
    const todo = note?.todos?.find(item => item.id === todoId);
    if (!todo) throw Error('原笔记中的这条待办已移除');
    const expected=edit.appendToCompleted;
    if(expected&&(note?.archivedAt||!todo.completedAt||todo.completedAt!==expected.completedAt||
        todo.text!==expected.text||todo.scheduleTitle!==expected.scheduleTitle||todo.dueAt!==expected.dueAt||
        todo.followup&&!todo.followup.receivedAt))throw Error('日程已变化，请重新选择已完成的日程。');
    if (edit.expectedAt !== undefined && (todo.outcome?.at ?? null) !== edit.expectedAt)
      throw Error('这份结果刚有更新，请重新打开');
    const files = validateTaskAttachments([...(todo.outcome?.files ?? []), ...(edit.appendFiles ?? [])]);
    if (text || url || files.length) {
      const projectId = (edit.projectId ?? todo.outcome?.projectId)?.trim();
      const purpose = (edit.purpose ?? todo.outcome?.purpose)?.trim();
      if (todo.outcome?.usedBy?.some(target => 'projectId' in target && target.projectId !== projectId))
        throw Error('请先从原项目任务中取消引用，再调整归属');
      if (todo.followup && !todo.followup.receivedAt) todo.followup.receivedAt = at;
      todo.outcome = { at, ...(files.length && {files}), ...(todo.outcome?.usedBy && {usedBy:todo.outcome.usedBy}), text,
        ...(url && {url}), ...(projectId && {projectId}), ...(purpose && {purpose}) };
    }
    if (edit.progress) appendScheduleProgress(todo, edit.progress.id, edit.progress.text);
    if (edit.finish || todo.outcome) todo.completedAt ??= at;
  },noteId);
}

export async function assignTodoMaterial(noteId: string, todoId: string, expectedAt: string, projectId: string): Promise<void> {
  if (!projectId.trim() || projectId.length > 256) throw Error('请选择项目');
  await mutateKnowledge(library => {
    const note = library.notes.find(item => item.id === noteId && !item.archivedAt);
    const todo = note?.todos?.find(item => item.id === todoId);
    if (!todo?.completedAt || !todo.outcome || todo.outcome.at !== expectedAt ||
        (todo.followup && !todo.followup.receivedAt)) throw Error('这份材料刚有变化，请刷新后再试');
    if (todo.outcome.projectId && todo.outcome.projectId !== projectId) throw Error('这份材料已归入其他项目');
    todo.outcome.projectId = projectId;
  },noteId);
}

export async function setNoteTodoCompleted(noteId: string, todoId: string, completed: boolean): Promise<void> {
  const at = new Date().toISOString();
  await mutateKnowledge(library => {
    const todo = library.notes.find(item => item.id === noteId)?.todos?.find(item => item.id === todoId);
    if (!todo) throw new Error('原笔记中的这条待办已移除');
    if (completed) todo.completedAt ??= at;
    else delete todo.completedAt;
  },noteId);
}

export async function deleteKnowledgeNote(noteId:string,draftFiles:readonly string[],reviewed?:KnowledgeNote) {
  const draftKeys = outcomeDraftKeysForNote(noteId);
  const resultFiles = draftKeys.flatMap(k=>readOutcomeDraft(k)?.files.map(f=>f.id) ?? []);
  const library = await mutateKnowledge(library=>{
    if(reviewed&&JSON.stringify(library.notes.find(n=>n.id===noteId))!==JSON.stringify(reviewed))
      throw Error('这篇笔记的内容或关联资料已变化，请重新核对。');
    eraseKnowledgeNote(library,noteId,[...draftFiles,...resultFiles]);
  });
  draftKeys.forEach(key=>localStorage.removeItem(key));
  return library;
}

// Keep failed removals in the library so closing the app cannot lose pending file cleanup.
export async function purgeDeletedNoteFiles() {
  const library=await readKnowledge();
  const ids=unreferencedNoteFiles(library);
  const removed=new Set<string>();
  let failure:unknown;
  for(const id of ids) {
    try { await removeOutputFile(KNOWLEDGE_FILES,id);removed.add(id); }
    catch(error) { failure=error; }
  }
  if(removed.size) await mutateKnowledge(latest=>{
    const keep=(latest.orphanedNoteFiles??[]).filter(id=>!removed.has(id));
    if (keep.length) latest.orphanedNoteFiles=keep;
    else delete latest.orphanedNoteFiles;
  });
  if(failure) throw failure;
}

export async function confirmNoteAction(answerNoteId:string,answerId:string):Promise<void> {
  const library=await mutateKnowledge(library=>applyNoteAction(library,answerNoteId,answerId,new Date().toISOString()),answerNoteId);
  const plan=library.notes.find(n=>n.id===answerNoteId)?.expansions.find(e=>e.id===answerId)?.actionPlan;
  if(plan?.status!=='applied')throw Error(plan?.message??'笔记未修改，请重新提问。');
}

export async function saveNoteCover(noteId: string, original: string | undefined, choice?: {id:string; url:string}, newNote?: KnowledgeNote) {
  await mutateKnowledge(library => {
    let note = library.notes.find(item => item.id === noteId);
    if (!note) {
      if (!choice || newNote?.id !== noteId || library.deletedNoteIds?.includes(noteId)) throw Error('这篇笔记已不存在，请重新打开。');
      note = {...newNote};
      library.notes.push(note);
    }
    if (note.coverId !== original && note.coverId !== choice?.id) throw Error('封面已在其他窗口更改，请重新打开后选择。');
    if (note.coverId !== choice?.id) delete note.projectGuideCover;
    note.coverId = choice?.id;
    if (choice?.id.startsWith('local-')) (library.coverImages ??= {})[choice.id] = choice.url;
    if (original && library.coverImages && !library.notes.some(item => item.coverId === original)) delete library.coverImages[original];
  }, noteId);
}

export async function createScheduleTodo(title: string, date: string, time: string, zone: string, id:string=crypto.randomUUID(), reservedMinutes=0, options?:{association?:ScheduleAssociation;sourceNoteId?:string}) {
  const {association,sourceNoteId}=options??{};
  if(association&&!validAssociation(association))throw Error('请选择有效的日程归属。');
  checkSlot(reservedMinutes,!time);
  const dueAt = instant(time || '24:00', date, zone);
  const text = todoLineText(title);
  if (!text) throw new Error('请填写待办内容。');
  const createdAt = new Date().toISOString();
  let noteId='';
  const group = 'schedule-note-' + date + '-';
  const newId = group + crypto.randomUUID();
  await mutateKnowledge(library => {
    if(sourceNoteId&&!library.notes.some(n=>n.id===sourceNoteId&&!n.archivedAt))throw Error('来源笔记已变化，请重新打开。');
    const existing=library.notes.find(n=>n.todos?.some(todo=>todo.id===id));
    if(existing){
      const todo=existing.todos!.find(todo=>todo.id===id)!;
      if(existing.archivedAt||!sameAssociation(todo.association,association)||todo.sourceNoteId!==sourceNoteId||todo.dueAt!==dueAt||todo.text!==text||(todo.reservedMinutes??0)!==reservedMinutes)throw Error('已保存的待办有变化，请从日程中编辑。');
      noteId=existing.id;
      return;
    }
    // Once someone filed the whole day note, appending a later personal or
    // unrelated appointment would also add its text to that project's document.
    const index = library.notes.findIndex(n => n.id.startsWith(group) && !n.archivedAt &&
      !n.studio?.work?.owner&&!n.specProjectId&&!n.projectTripPlan&&n.studio?.kind!=='travel');
    const previous = library.notes[index];
    const body = previous?.body ? previous.body + '\n\n' + title : title;
    const note: KnowledgeNote = previous ? updateNote(previous, { title: previous.title, body }, createdAt) :
      { id: newId, title: '日程待办 · ' + date, body, revision: 1, createdAt, updatedAt: createdAt, attachments: [], expansions: [], history: [] };
    note.todos = [...(note.todos ?? []), { id, text, ...(association&&{association}), ...(sourceNoteId&&{sourceNoteId}), scheduleLine: title, lineIndex: body.split('\n').length - 1, dueAt, createdAt, dayEnd: !time, ...(reservedMinutes&&{reservedMinutes}) }];
    noteId=note.id;
    if (previous) library.notes[index] = note;
    else library.notes.unshift(note);
  });
  return {noteId,todoId:id};
}

export async function saveNoteDate(id:string, original:string|undefined, date:string, seed:KnowledgeNote) {
  if (!Number.isFinite(Date.parse(date))) throw Error('请选择有效的日期时间。');
  await mutateKnowledge(library=>{
    let note=library.notes.find(item=>item.id===id);
    if (!note) {
      if (library.deletedNoteIds?.includes(id) || seed.id!==id) throw Error('这篇笔记已删除。');
      note={...seed};
      library.notes.push(note);
    }
    if (note.noteDate!==original && note.noteDate!==date) throw Error('日期已更改，请重新打开后选择。');
    note.noteDate=date;
  },id);
}
