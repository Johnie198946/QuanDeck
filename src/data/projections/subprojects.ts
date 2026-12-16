import {businessTasks} from '../businessTasks';
import {taskCloseouts} from '../taskCloseout';
import type {Snapshot} from '../types';

/** One projection for the directory and the project. Children remain ordinary
 * tasks in the parent project. Pending review never counts as completion. */
export function subprojectOverview(snapshot:Snapshot) {
  const groups=snapshot.projectPlanning?.subprojects??[];
  const ids=new Set(groups.map(group=>group.id));
  const closeouts=taskCloseouts(snapshot);
  const rows=businessTasks(snapshot).flatMap(task=>{
    const state=snapshot.collaboration?.tasks[task.id];
    if(state?.archived)return [];
    const result=closeouts.get(task.id)!;
    const source=task.inputs?.find(input=>input.noteSource)?.noteSource;
    const owner=state?.owner??task.owner;
    const personal=!!task.personalChecklist && owner==='me' && !task.sessionIds.length && !state?.activeRunId &&
      !state?.latestSubmissionId && !state?.acceptedArtifactId && !result.children.length && !task.manualClosure &&
      !state?.dependencies.length && !result.root.query && state?.status!=='cancelled';
    const label=result.done?'已完成':state?.status==='running'?'进行中':result.root.label;
    return [{task,source,owner,personal,state,done:result.done,label,goal:result.root.goal}];
  });
  return {
    groups:groups.map(group=>{
      const tasks=rows.filter(row=>row.task.subprojectId===group.id);
      return {...group,tasks,total:tasks.length,done:tasks.filter(row=>row.done).length,
        running:tasks.filter(row=>!row.done&&row.state?.status==='running').length};
    }),
    loose:rows.filter(row=>!row.task.subprojectId||!ids.has(row.task.subprojectId)),
  };
}
