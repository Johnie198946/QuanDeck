import {associationScope} from './projections/projectProgress';
import {noteDueEndsDay,type ScheduleAssociation} from './noteTodos';
import {readKnowledge} from './knowledgeStore';
import {noteTaskKey} from './noteTaskSource';
import {linkedTasks} from './projections/taskLinks';
import type {WorkdeckDataSource} from './repository';

export type ScheduleChoice=ScheduleAssociation&{mode:'new'|'existing'|'project'};
export async function scheduleAssociation(api:Pick<WorkdeckDataSource,'listProjects'>,choice:ScheduleChoice,edit?:{noteId:string;todoId:string}){
  const projects=await api.listProjects();
  if(edit&&linkedTasks(projects).resolve(edit.noteId,edit.todoId))throw Error('这条日程已绑定任务，请重新打开。');
  const {projectId,subprojectId,taskId,mode}=choice;
  const scope=associationScope(projects,choice);
  if(!scope||mode==='existing'&&(!taskId||!('task' in scope)||scope.subproject!==subprojectId)||
    mode!=='existing'&&taskId)throw Error('项目或任务已变化，请重新选择。');
  if(mode==='new')return;
  return {projectId,...(subprojectId&&{subprojectId}),...(taskId&&{taskId})};
}

/** A retry reuses the same note and task. Linking follows the journal's personal
 * task path without starting an Agent or scheduling another reminder. */
export async function registerProjectTodo(api:Pick<WorkdeckDataSource,'createTaskWithAttachments'|'listProjects'>,projectId:string,ref:{noteId:string;todoId:string},subprojectId?:string){
  const [projects,library]=await Promise.all([api.listProjects(),readKnowledge()]);
  const project=projects.find(s=>s.project.id===projectId&&!s.project.deletedAt);
  const note=library.notes.find(n=>n.id===ref.noteId&&!n.archivedAt);
  const todo=note?.todos?.find(row=>row.id===ref.todoId);
  if(!project||!note||!todo||todo.completedAt||todo.follows||todo.association)throw Error('项目或待办已变化，请重新打开日程。');
  const group=project.projectPlanning?.subprojects?.find(g=>g.id===subprojectId);
  if(subprojectId&&!group)throw Error('子项目已变化，请重新选择。');
  const link=linkedTasks(projects).resolve(note.id,todo.id);
  if(link?.single?.snapshot.project.id===projectId&&link.single.task.subprojectId===subprojectId)return link.single.task.id;
  if(link)throw Error('这条待办已有任务记录，请在原项目中查看。');
  const result=await api.createTaskWithAttachments(todo.text,[],projectId,{
    key:noteTaskKey(note.id,todo.lineIndex,todo.text),title:note.title,sourceDueAt:todo.dueAt,sourceDayEnd:noteDueEndsDay(todo,note.updatedAt),
    noteSource:{...ref,lineIndex:todo.lineIndex},
    organization:{personal:true,...(group&&{name:group.name}),expectedRevision:project.projectPlanning?.revision??0,
      ...(todo.scheduleTitle&&{personalGoal:todo.scheduleTitle})},
  });
  if(!result.ok||!result.taskId)throw Error(result.message||'未能写入项目。');
  return result.taskId;
}
