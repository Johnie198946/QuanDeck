import assert from 'node:assert/strict';
import {agendaEntryResults} from '../src/data/agendaEntryResults';
import type {AgendaEntry} from '../src/data/agendaSchedule';
import {applyCollaboration} from '../src/data/collaboration';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {createEmptySnapshot} from '../src/data/projectStorage';
import type {Session, WorkItem} from '../src/data/types';

const at = '2026-12-12T09:00:00Z';
const project = createEmptySnapshot({id:'agenda-preview', name:'测试项目'});
const projectId = project.project.id;
const title = '查机票';
const note: KnowledgeNote = {id:'trip', title:'旅行', body:title, createdAt:at, updatedAt:at, revision:1,
  expansions:[], attachments:[], history:[], todos:[{id:'todo-a', lineIndex:0, text:title, dueAt:at, createdAt:at}]};

function addTask(id:string, todoId?:string) {
  project.tasks[id] = {id, title, sessionIds:[], completion:null, manualLock:false, createdAt:at,
    inputs:[{id:'input-'+id, at, text:title, noteSource:{noteId:note.id, lineIndex:0, todoId}}]};
}
function addPlan(taskId:string, workItemId?:string) {
  const planId = 'plan-'+(workItemId ?? taskId);
  project.plans.push({id:planId, title, taskId, workItemId, kind:'fixed', start:'09:00', minutes:30, actual:[]});
  return {key:planId, title, source:'测试', at:Date.parse(at), done:false, projectId, planId, taskId};
}
function finalReply(taskId:string, id:string, day:number) {
  const timestamp = `2026-12-${day}T09:00:00Z`;
  const round = {id:'result-'+id, reply:id, at:timestamp};
  const runtime = {relay:true, purpose:'execution', projectId, taskId, runId:'run-'+id, finalReplyId:round.id,
    taskInputIds:project.tasks[taskId].inputs!.map(input=>input.id)} as Session['runtime'];
  project.tasks[taskId].sessionIds.push(id);
  project.sessions[id] = {id, taskId, origin:'dispatch', agentId:'codex', title, startedAt:timestamp, lastActivity:timestamp,
    dispatchPhase:'acknowledged', status:'waiting_reply', runtime, step:null, tokens:null, subAgents:[], counted:true,
    rounds:[{id:'working-'+id, at, reply:'正在检索'}, round]};
}
addTask('first','todo-a');
addTask('second');
const first = addPlan('first');
const second = addPlan('second');
// Both tasks share the exact note, title and text selection.
finalReply('first','第一轮',10);
finalReply('first','第二轮',11);
finalReply('second','另一个任务',12);
const read = (entry:AgendaEntry, notes:KnowledgeNote[]=[note]) => agendaEntryResults(entry, notes, [project]);
const answers = (entry:AgendaEntry, notes?:KnowledgeNote[]) => read(entry, notes).replies.map(row=>row.receipt.text);
assert.deepEqual(answers(first), ['第二轮','第一轮']);
assert.deepEqual(answers(second), ['另一个任务']);
assert.deepEqual(read(first).sources.map(source=>[source.note.id, source.quote]), [[note.id,title]]);
const todo:AgendaEntry = {key:'todo', noteId:note.id, todoId:'todo-a', title, source:note.title, at:Date.parse(at), done:false};
assert.deepEqual(answers(todo), ['第二轮','第一轮']);
assert.deepEqual(answers({...todo,todoId:'missing'}), []);
assert.deepEqual(answers({...first,taskId:second.taskId}), []);
assert.deepEqual(answers({...first,projectId:'different'}), []);

const rootId = 'project-only';
addTask(rootId);
const whole = addPlan(rootId);
const child = addPlan(rootId, 'visit');
const items:Record<string,WorkItem> = {};
for (const id of ['visit','stay']) items[id] = {id, rootTaskId:rootId, parentTaskId:rootId, title:id, phase:'', dependsOnTaskIds:[],
  status:'done', attemptIds:[]};
project.orchestrations![rootId] = {taskId:rootId, label:rootId, startedAt:at, syncedAt:at, coordinationTokens:null,
  phases:[], executors:{}, items, itemOrder:Object.keys(items), attempts:{},
  capabilities:{subAgents:false,steps:false,tokens:false,permissionEvents:false}};
const file = {id:'cover',name:'路线图.png',type:'image/png',size:512};
for (const [id,workItemId] of [['parent',undefined], ['map','visit'], ['hotel','stay']]) {
  project.outputs![id!] = {id:id!,title:id!,taskId:rootId,workItemId,origin:'human',status:'published',
    body:'',links:[],attachments:[file],createdAt:at,updatedAt:at};
}
assert.deepEqual(read(whole, []).replies.map(row=>row.receipt.entry?.record.outputId), ['parent']);
const childResults = read(child, []);
assert.equal(childResults.sources.length, 0);
assert.deepEqual(childResults.replies.map(row=>row.receipt.entry?.record.outputId), ['map']);
assert.deepEqual(childResults.replies[0].receipt.entry?.record.attachments, [file]);

const result = applyCollaboration(project, {projectId, idempotencyKey:'silent-task', type:'create_task',
  payload:{title:'自动补齐',goal:'整理交付',owner:'me',criteria:['核对完整性']}}, {kind:'human'});
assert(result.ok, result.message);
const repairTask = result.resourceId!;
const repairPlan = addPlan(repairTask);
const submitted = applyCollaboration(project, {projectId, taskId:repairTask, idempotencyKey:'silent-result', type:'submit',
  expectedVersion:project.collaboration!.tasks[repairTask].version, payload:{title:'第一版',body:'等待补齐'}}, {kind:'human'});
assert(submitted.ok, submitted.message);
assert.deepEqual(answers(repairPlan, []), ['等待补齐']);
const submission = project.collaboration!.submissions.find(row=>row.id===submitted.resourceId)!;
submission.automaticRepair = {state:'sent', reason:'等待补齐',
  target:{projectId, taskId:repairTask, sessionId:'repair',agentId:'codex',hash:'original'}};
assert.deepEqual(answers(repairPlan, []), [], 'project reader observes the silent repair');
project.tasks[repairTask].inputs = [{id:'note-repair',text:title,at,noteSource:{noteId:note.id,lineIndex:0}}];
assert.deepEqual(answers(repairPlan), [], 'an empty anchored result keeps the repair private');
console.log('agenda entry results: exact task, todo and work item; replies, files and silent repairs passed');
