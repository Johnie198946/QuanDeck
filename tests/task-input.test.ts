import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { noteTaskKey, legacyNoteSources } from '../src/data/noteTaskSource';
import { confirmableNoteReply, projectNoteActivity, unreadReceiptCount, isUnreadReceipt } from '../src/data/noteReceipts';
import type { KnowledgeNote } from '../src/data/knowledgeNotes';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { createRuntimeDataSource } from '../src/data/runtimeDataSource';
import { applyCollaboration, confirmRelayReplyCommand } from '../src/data/collaboration';
import { canReplyToTask } from '../src/data/taskInput';
import type { RuntimeDriver, RuntimeEvent, RuntimeRunInput } from '../src/data/runtimeContracts';

const memory = new Map<string, string>();
let failSave = false;
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => { if (failSave) throw new Error('disk full'); memory.set(key, value); },
  removeItem: (key: string) => memory.delete(key),
} });

(async () => {
  const base = new LocalWorkdeckDataSource();
  const projectId = (await base.createProject({ name: 'Task input' })).projectId!;
  const quote = '核对展览地点';
  const note: KnowledgeNote = {id:'note-a', title:'已改名', body:'开场\n'+quote, createdAt:'2026-11-26T02:00:00Z', updatedAt:'2026-11-26T02:00:00Z',
    revision:1,attachments:[],history:[],expansions:[]};
  const link = {noteId:note.id,lineIndex:1,todoId:'todo-a'};
  const fingerprint = 'note-' + createHash('sha256').update(JSON.stringify([note.id,1,quote])).digest('hex');
  assert.equal(noteTaskKey(note.id,1,quote),fingerprint);
  const old = await base.createTaskWithAttachments(quote,[],projectId,{key:fingerprint,title:'原名'});
  assert(old.ok);
  const recovered = legacyNoteSources([await base.load()],[{...note,id:'duplicate-text'},note]);
  assert.equal(recovered.get(fingerprint)?.noteId,note.id);
  assert.equal(legacyNoteSources([await base.load()],[{...note,id:'unrelated'}]).size,0);
  const otherNote = {...note,id:'unrelated'};
  const legacyLinks = projectNoteActivity([await base.load()], [note,otherNote]).tasksByNote;
  assert.deepEqual(legacyLinks.get(note.id)?.map(row => row.taskId), [old.taskId]);
  assert.equal(legacyLinks.has(otherNote.id), false, 'matching text on a different note cannot inherit a task');
  const upgraded = await base.createTaskWithAttachments(quote,[],projectId,{key:fingerprint,title:note.title,noteSource:link});
  assert.equal(upgraded.taskId,old.taskId);
  const editedQuote='核对展览地点和时间';
  const resend=await base.createTaskWithAttachments(editedQuote,[],projectId,{key:noteTaskKey(note.id,3,editedQuote),title:note.title,noteSource:{...link,lineIndex:3}});
  assert.equal(resend.taskId,old.taskId,'same todo stays linked after moving and rewording');
  assert.equal((await base.load()).tasks[old.taskId!].inputs?.[0].text,'来自笔记《原名》\n'+quote);
  assert.deepEqual((await base.load()).tasks[old.taskId!].inputs?.[0].noteSource,link);
  const taskId = (await base.createTaskWithAttachments('整理攻略', [], projectId)).taskId!;
  assert((await base.addTaskInput(projectId, taskId, '情侣两人，预算两万元', 'input-1')).ok);
  assert((await base.addTaskInput(projectId, taskId, '情侣两人，预算两万元', 'input-1')).ok, 'save retry is idempotent');
  assert.equal((await base.addTaskInput(projectId, taskId, 'changed', 'input-1')).ok, false);
  assert.equal((await base.addTaskInput(projectId, taskId, '  ', 'empty')).ok, false);
  const restored = new LocalWorkdeckDataSource();
  const savedSnapshot = await restored.load();
  const sentAnchor = projectNoteActivity([savedSnapshot],[note]).receipts.get(note.id)?.[0];
  assert.deepEqual(sentAnchor?.sources?.map(s=>[s.taskId,s.received]), [[old.taskId,false]], 'sending creates a visible receipt before Agent acknowledgment');
  assert.equal(sentAnchor?.receipts.length,0, 'saving a task does not fabricate a result');
  const linksBeforeResult = projectNoteActivity([savedSnapshot],[note]).tasksByNote.get(note.id);
  assert.deepEqual(linksBeforeResult?.map(row => [row.projectId,row.taskId]), [[projectId,old.taskId]], 'one persistent link even if the task has multiple source inputs');
  const otherProject = structuredClone(savedSnapshot);
  otherProject.project.id = 'other-project';
  const bothProjects = projectNoteActivity([savedSnapshot,otherProject],[note]).tasksByNote.get(note.id);
  assert.deepEqual(bothProjects?.map(row=>[row.projectId,row.taskId]), [[projectId,old.taskId],['other-project',old.taskId]], 'project id disambiguates otherwise identical tasks');
  otherProject.project.deletedAt = new Date().toISOString();
  assert.equal(projectNoteActivity([savedSnapshot,otherProject],[note]).tasksByNote.get(note.id)?.length,1);
  assert.equal((await restored.load()).tasks[taskId].inputs?.length, 1, 'notes survive an application restart');
  assert.equal((await restored.load()).tasks[taskId].title, '整理攻略', 'input does not replace task identity');
  const before = await base.load();
  failSave = true;
  await assert.rejects(base.addTaskInput(projectId, taskId, 'must stay unsaved', 'input-failed'), /未保存/);
  failSave = false;
  assert.deepEqual(await base.load(), before, 'storage failure cannot appear as a saved input');
  const otherProjectId = (await base.createProject({ name: 'Other project' })).projectId!;
  assert.equal((await base.addTaskInput(otherProjectId, taskId, 'wrong task', 'wrong')).ok, false);
  assert((await base.addTaskInput(projectId, taskId, '偏好小众体验', 'input-2')).ok, 'pending save remains bound to the original project');
  assert.equal((await base.load()).project.id, otherProjectId);
  await base.switchProject(projectId);
  await base.registerAgent({ id: 'codex', name: 'Codex', short: 'Codex', color: '#556677' });
  const calls: RuntimeRunInput[] = [], controls: unknown[] = [];
  let listener = (_event: RuntimeEvent) => {}, sequence = 0;
  const driver: RuntimeDriver = {
    subscribe: callback => { listener = callback; return () => {}; }, listRuns: () => [], scan: async () => ({ sessions: [] }),
    control: async (runId, action, payload) => { controls.push({ runId, action, payload }); },
    run: async input => { calls.push(input); return { runId: `run-${calls.length}`, sessionId: `source-${calls.length}`, connectionId: input.connectionId, acceptedAt: new Date().toISOString() }; },
  };
  const source = createRuntimeDataSource(base, driver);
  await source.bindRuntimeConnection('codex', { tool: 'codex', connectionId: 'connection-a', projectPath: '/project-a' });
  const file = { id: 'file-1', name: 'requirements.txt', type: 'text/plain', size: 12 };
  await base.setTaskAttachments(projectId, taskId, [file]);
  let resume!: () => void, notify!: () => void;
  const started = new Promise<void>(resolve => { notify = resolve; });
  const blocked = new Promise<void>(resolve => { resume = resolve; });
  driver.prepareAttachments = async () => { notify(); await blocked; return [{ id: file.id, name: file.name, path: '/project-a/file.txt' }]; };
  const staleDispatch = source.dispatch(taskId, 'codex');
  await started;
  assert((await base.addTaskInput(projectId, taskId, '新增了日期要求', 'input-3')).ok);
  resume();
  assert.equal((await staleDispatch).ok, false, 'a note saved during asynchronous preparation invalidates stale dispatch');
  assert.equal(calls.length, 0);
  assert((await source.dispatch(taskId, 'codex')).ok);
  assert.match(calls[0].prompt, /情侣两人，预算两万元/);
  assert.match(calls[0].prompt, /偏好小众体验/);
  assert.match(calls[0].prompt, /新增了日期要求/);
  let snapshot = await source.load();
  assert(snapshot.collaboration!.contextPackages.some(context => context.prompt === calls[0].prompt), 'the saved audited prompt is the delivered prompt');
  const sessionId = snapshot.tasks[taskId].sessionIds[0], session = snapshot.sessions[sessionId];
  const linked = structuredClone(snapshot);
  const linkedTask = linked.tasks[old.taskId!], answer = linked.sessions[sessionId];
  const inputId = linkedTask.inputs![0].id;
  linkedTask.sessionIds = [sessionId];
  answer.taskId = linkedTask.id;
  const answerTime = '2026-11-26T09:10:00Z';
  answer.rounds = [{id:'final-reply', at:answerTime, reply:'## 行程建议'}];
  answer.dispatchPhase = 'acknowledged';
  answer.status = 'waiting_reply';
  const rt = answer.runtime!;
  Object.assign(rt, {relay:true, taskId:linkedTask.id, taskInputIds:[inputId], finalReplyId:'final-reply'});
  // This fixture moves the execution to an older task. A binding to the
  // original task must not be accepted as evidence for the new owner.
  if(rt.collaboration?.runId){
    const invalid=projectNoteActivity([linked],[note]).receipts.get(note.id);
    assert(!invalid?.some(a=>a.receipts.some(r=>r.kind==='回复')));
    assert(!invalid?.some(a=>a.sources?.some(s=>s.taskId===linkedTask.id&&s.received)));
    delete rt.collaboration;
  }
  const first = projectNoteActivity([linked],[note]).receipts.get(note.id)?.find(anchor=>anchor.receipts.some(row=>row.kind==='回复'));
  assert(first?.sources?.some(source=>source.taskId===linkedTask.id && source.received), 'snapshot records real input acceptance');
  const noteRow = first.receipts.find(row=>row.kind==='回复')!;
  const noteTurn = confirmableNoteReply(linked,noteRow);
  assert(noteTurn && !noteTurn.confirmed);
  assert.equal(confirmableNoteReply(linked,{...noteRow,replyTurn:{...noteRow.replyTurn!,roundId:'different-turn'}}),undefined);
  const adjudicated = structuredClone(linked);
  const confirm = confirmRelayReplyCommand(adjudicated,noteRow.taskId,noteRow.itemId,noteTurn);
  assert.equal(applyCollaboration(adjudicated,confirm,{kind:'human'}).ok,true);
  const recorded = projectNoteActivity([adjudicated],[note]).receipts.get(note.id)!.flatMap(anchor=>anchor.receipts).find(row=>row.id===noteRow.id)!;
  assert(recorded.replyTurn?.confirmed && confirmableNoteReply(adjudicated,recorded)?.confirmed, 'refresh reads acknowledgement from the task');
  assert.ok(isUnreadReceipt(noteRow));
  assert.equal(isUnreadReceipt(recorded),false);
  assert.equal(unreadReceiptCount([{...first,receipts:[recorded]}]),0,'confirmation outside a note clears only its matching badge');
  assert.equal(adjudicated.tasks[linkedTask.id].completion,linked.tasks[linkedTask.id].completion);
  assert.equal(adjudicated.collaboration!.reviews.length,0);
  assert.equal(applyCollaboration(adjudicated,confirm,{kind:'human'}).replayed,true);
  // A follow-up in the same run can replace the last final ID without creating a previousTurns entry.
  const continued = structuredClone(adjudicated);
  const continuedSession = continued.sessions[sessionId];
  const currentRound = {id:'new-final',at:'2026-11-26T10:00:00Z',reply:'第二次答复'};
  const progress = {id:'progress',at:'2026-11-26T09:55:00Z',reply:'我会先核对路线'};
  continuedSession.rounds.push(progress,currentRound);
  continuedSession.runtime!.finalReplyId = currentRound.id;
  continuedSession.runtime!.confirmedReplyId = undefined;
  const confirmation = continued.collaboration!.events.find(e=>e.type==='relay_reply_confirmed')!;
  for (const [task,session,run] of [
    [taskId,sessionId,rt.runId], [linkedTask.id,'other-session',rt.runId], [linkedTask.id,sessionId,'other-run'],
  ]) continued.collaboration!.events.push({...confirmation,taskKey:task,detail:JSON.stringify([session,run,progress.id])});
  const continuedRows = () => projectNoteActivity([continued],[note]).receipts.get(note.id)!
    .flatMap(anchor => anchor.receipts).filter(row => row.kind === '回复');
  const replyRows = continuedRows();
  assert.deepEqual(replyRows.map(row=>row.text), [currentRound.reply,noteRow.text]);
  assert.equal(unreadReceiptCount([{...first,receipts:replyRows}]),1,'new work on the same session is still unread');
  assert.equal(unreadReceiptCount([{...first,receipts:replyRows}],[replyRows[0].id]),0);
  assert.deepEqual(replyRows[1].replyTurn,{...noteRow.replyTurn,confirmed:true});
  assert.equal(confirmableNoteReply(continued,replyRows[1]),undefined, 'a historical answer can be read but cannot be accepted as the current reply');
  continuedSession.status='running';
  assert.deepEqual(continuedRows().map(row=>row.text),[noteRow.text], 'an active follow-up preserves confirmed history only');
  continuedSession.runtime!.taskInputIds=[];
  continuedSession.runtime!.controlDeliveries={['input:'+inputId]:{fingerprint:'source',status:'sent',at:progress.at,sentAt:progress.at}};
  assert.deepEqual(continuedRows(),[], 'later note inputs cannot inherit earlier confirmed answers');
  const pendingQuestion = structuredClone(linked);
  const waiting = pendingQuestion.sessions[sessionId];
  waiting.runtime!.request = {id:'info-1',kind:'question',prompt:'哪一天出发？'};
  assert.equal(confirmableNoteReply(pendingQuestion,noteRow),undefined);
  assert(projectNoteActivity([pendingQuestion],[note]).receipts.get(note.id)!.flatMap(a=>a.receipts).some(row=>row.requestSessionId===sessionId && row.text.includes('哪一天出发')));
  const receipts = (n:KnowledgeNote) => projectNoteActivity([linked],[note, otherNote]).receipts.get(n.id)
    ?.flatMap(anchor => anchor.receipts).filter(row => row.kind === '回复').map(row => row.text) ?? [];
  assert.deepEqual(receipts(note), ['## 行程建议']);
  assert.deepEqual(receipts(otherNote), [], 'the same text on another note is not a source');
  answer.status = 'running';
  assert.deepEqual(receipts(note), [], 'active output is not a settled reply');
  answer.status = 'waiting_reply';
  rt.taskInputIds = [];
  assert.deepEqual(receipts(note), [], 'an unbound turn cannot be attributed to the note');
  rt.controlDeliveries = {['input:'+inputId]:{fingerprint:'source',status:'sent',at:'2026-11-26T09:00:00Z',sentAt:'2026-11-26T09:15:00Z'}};
  assert.deepEqual(receipts(note), [], 'an input actually delivered after the answer cannot bind it');
  rt.controlDeliveries['input:'+inputId].sentAt = '2026-11-26T09:05:00Z';
  assert.deepEqual(receipts(note), ['## 行程建议']);
  answer.previousTurns = [{runtime:structuredClone(rt),dispatchPhase:'acknowledged'}];
  assert.deepEqual(receipts(note), ['## 行程建议'], 'a reply appears once across resumed turn metadata');
  rt.finalReplyId = null;
  assert.deepEqual(receipts(note), ['## 行程建议'], 'resuming retains the answer to the previous input');
  assert.equal(canReplyToTask(snapshot, session), false, 'queued executions cannot accept a second prompt');
  assert.equal((await source.controlSession(sessionId, 'reply', { prompt: 'too early' })).ok, false);
  const emit = async (values: Partial<RuntimeEvent>) => {
    listener({ id: `event-${++sequence}`, sequence, at: new Date(Date.now() + sequence * 1000).toISOString(), runId: session.runtime!.runId!, sessionId: 'source-1', ...values });
    await source.flushRuntime();
  };
  await emit({ status: 'waiting_reply' });
  snapshot = await source.load();
  assert(canReplyToTask(snapshot, snapshot.sessions[sessionId]));
  assert((await source.controlSession(sessionId, 'reply', { prompt: '周三晚出发' })).ok);
  const control = controls[0] as {runId:string;action:string;payload:{prompt:string;displayPrompt:string}};
  assert.equal(control.runId, session.runtime!.runId);
  assert.equal(control.action, 'reply');
  const followup = control.payload;
  assert.equal(followup.displayPrompt,'周三晚出发');
  assert.match(followup.prompt,/^周三晚出发[\s\S]+项目台账[\s\S]+协作黑板/);
  await emit({ status: 'waiting_permission', request: { id: 'approval', kind: 'permission', prompt: 'Continue?' } });
  snapshot = await source.load();
  assert.equal(canReplyToTask(snapshot, snapshot.sessions[sessionId]), false, 'free text must not bypass pending permission requests');
  source.dispose();
  console.log('task input: persistence, project binding, idempotency, failed-save rollback, actual context delivery, stale-dispatch guard and safe reply');
})().catch(error => { console.error(error); process.exitCode = 1; });
