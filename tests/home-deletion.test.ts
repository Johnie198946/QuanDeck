import assert from 'node:assert/strict';
import { agendaDeletion, boardDeletion } from '../src/data/homeDeletion';
import { cancelAgendaQuestion, liveAgendaQuestions, setAgendaQuestion } from '../src/data/agendaQuestions';
import { scheduleEntries } from '../src/data/agendaSchedule';
import { emptyKnowledge, type KnowledgeNote } from '../src/data/knowledgeNotes';
import { noteTaskKey } from '../src/data/noteTaskSource';
import { homeBoardCards } from '../src/data/projections/homeBoardData';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { pruneTaskWorkbenchLinks } from '../src/data/workbenchTaskBrief';
import { pruneTaskTodos } from '../src/data/taskTodoDeletion';

const storage = new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>storage.get(key)??null,
  setItem:(key:string,value:string)=>storage.set(key,value),
  removeItem:(key:string)=>storage.delete(key),
}});

(async()=>{
  const api = new LocalWorkdeckDataSource();
  const projectId = (await api.createProject({name:'画展'})).projectId!;
  const library = emptyKnowledge();
  const title='校对预算', at=new Date().toISOString();
  const todo = {id:'budget',text:title,createdAt:at,dueAt:at,lineIndex:0};
  const note:KnowledgeNote = {id:'source',title:'会前记录',body:title+'\n'+title,createdAt:at,updatedAt:at,revision:1,history:[],attachments:[],expansions:[],
    todos:[{...todo,id:'later',follows:{parentId:'budget',progressId:'p'}},todo,{...todo,id:'same',lineIndex:1}]};
  library.notes.push(note);
  const source = {key:noteTaskKey(note.id,0,title),title:note.title,sourceDueAt:at,noteSource:{noteId:note.id,todoId:todo.id,lineIndex:0}};
  const taskId = (await api.createTaskWithAttachments(title,[],projectId,source)).taskId!;
  assert(taskId);
  await api.mutateRuntimeProject(projectId,draft=>{
    draft.plans.push({id:'meeting',date:draft.date,kind:'fixed',title,start:'12:30',minutes:30,actual:[]});
  });
  const snapshot = (await api.getProjectSnapshot(projectId))!;
  const entries = scheduleEntries(library.notes,[snapshot]);
  const task = entries.find(row=>'todoId' in row && row.todoId===todo.id)!;
  assert.deepEqual(agendaDeletion(task),{kind:'task',title,projectId,taskId,fromAgenda:true});
  const next = entries.find(row=>'todoId' in row && row.todoId==='later')!;
  assert.equal(agendaDeletion(next).kind,'todo','a follow-up never removes its parent');
  const meeting = entries.find(row=>'planId' in row && row.planId==='meeting')!;
  assert.deepEqual(agendaDeletion(meeting),{kind:'plan',title,projectId,planId:'meeting'});
  const board = homeBoardCards([snapshot],library.notes,new Map(),Date.now());
  assert.deepEqual(boardDeletion(board.find(card=>card.planId==='meeting')!),agendaDeletion(meeting));
  assert.deepEqual(boardDeletion(board.find(card=>card.taskId===taskId)!),{kind:'task',title,projectId,taskId});
  assert.deepEqual(boardDeletion(board.find(card=>card.todoId==='same')!),{kind:'todo',title,noteId:note.id,todoId:'same'});

  const other = structuredClone(snapshot);
  other.project.id = 'other';
  assert.equal(pruneTaskTodos(library,[snapshot.tasks[taskId]],[other]),false,'a shared checkbox survives');
  const split = scheduleEntries(library.notes,[snapshot,other]).find(row=>'todoId' in row && row.todoId===todo.id)!;
  assert.deepEqual(agendaDeletion(split),{kind:'todo',title,noteId:note.id,todoId:todo.id,split:true});
  other.tasks[taskId].inputs![0].noteSource!.todoId='later';
  assert.equal(pruneTaskTodos(library,[snapshot.tasks[taskId]],[other]),false,'retain the ancestor chain of a shared follow-up');

  assert((await api.deleteTask(taskId,projectId)).ok);
  const projects = await new LocalWorkdeckDataSource().listProjects();
  const saved = projects.find(p=>p.project.id===projectId)!;
  assert(pruneTaskWorkbenchLinks(library,saved,taskId,undefined,projects));
  assert.equal(pruneTaskWorkbenchLinks(library,saved,taskId,undefined,projects),false,'duplicate cleanup is harmless');
  assert.deepEqual(note.todos!.map(todo=>todo.id),['same']);
  assert.equal(note.body,title+'\n'+title);
  assert.equal(scheduleEntries(library.notes,projects).length,2);
  assert.equal(homeBoardCards(projects,library.notes,new Map(),Date.now()).length,2);
  const question={noteId:note.id,projectId,answerId:'a',question:'哪天布展',askedAt:Date.now()};
  setAgendaQuestion(question,true,()=>setAgendaQuestion(question,false));
  assert.throws(()=>cancelAgendaQuestion({...question}),/变化/);
  cancelAgendaQuestion(question);
  assert.deepEqual(liveAgendaQuestions(),[]);
  assert.throws(()=>cancelAgendaQuestion(question),/变化/);
  console.log('Home deletion: exact identity, merged schedule, follow-ups, shared references, questions and reopen passed.');
})().catch(error=>{ console.error(error);process.exitCode=1; });
