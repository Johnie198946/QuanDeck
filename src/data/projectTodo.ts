import {noteDueEndsDay} from './noteTodos';
import {readKnowledge} from './knowledgeStore';
import {noteTaskKey} from './noteTaskSource';
import {linkedTasks} from './projections/taskLinks';
import type {WorkdeckDataSource} from './repository';

/** A retry reuses the same note and task. Linking follows the journal's personal
 * task path without starting an Agent or scheduling another reminder. */
export async function registerProjectTodo(api:Pick<WorkdeckDataSource,'createTaskWithAttachments'|'listProjects'>,projectId:string,ref:{noteId:string;todoId:string}){
  const [projects,library]=await Promise.all([api.listProjects(),readKnowledge()]);
  const project=projects.find(s=>s.project.id===projectId&&!s.project.deletedAt);
  const note=library.notes.find(n=>n.id===ref.noteId&&!n.archivedAt);
  const todo=note?.todos?.find(row=>row.id===ref.todoId);
  if(!project||!note||!todo||todo.completedAt||todo.follows)throw Error('项目或待办已变化，请重新打开日程。');
  const link=linkedTasks(projects).resolve(note.id,todo.id);
  if(link?.single?.snapshot.project.id===projectId)return link.single.task.id;
  if(link)throw Error('这条待办已有任务记录，请在原项目中查看。');
  const result=await api.createTaskWithAttachments(todo.text,[],projectId,{
    key:noteTaskKey(note.id,todo.lineIndex,todo.text),title:note.title,sourceDueAt:todo.dueAt,sourceDayEnd:noteDueEndsDay(todo,note.updatedAt),
    noteSource:{...ref,lineIndex:todo.lineIndex},
    organization:{personal:true,expectedRevision:project.projectPlanning?.revision??0,
      ...(todo.scheduleTitle&&{personalGoal:todo.scheduleTitle})},
  });
  if(!result.ok||!result.taskId)throw Error(result.message||'未能写入项目。');
  return result.taskId;
}
