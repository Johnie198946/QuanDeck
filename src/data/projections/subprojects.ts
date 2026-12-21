import {isDiscarded} from '../taskClosure';
import {businessTasks,visibleSubprojects} from '../businessTasks';
import {reviewableArtifact,taskCloseouts} from '../taskCloseout';
import type {Snapshot} from '../types';

/** One projection for the directory and the project. Children remain ordinary
 * tasks in the parent project. Pending review never counts as completion. */
export function subprojectOverview(snapshot:Snapshot) {
  const tasks=businessTasks(snapshot).filter(task=>!isDiscarded(task.manualClosure));
  const groups=visibleSubprojects(snapshot,tasks);
  const ids=new Set(groups.map(group=>group.id));
  const closeouts=taskCloseouts(snapshot);
  const rows=tasks.flatMap(task=>{
    const state=snapshot.collaboration?.tasks[task.id];
    const result=closeouts.get(task.id)!;
    const source=task.inputs?.find(input=>input.noteSource)?.noteSource;
    const owner=state?.owner??task.owner;
    const personal=!!task.personalChecklist && owner==='me' && !task.sessionIds.length && !state?.activeRunId &&
      !state?.latestSubmissionId && !state?.acceptedArtifactId && !result.children.length && !task.manualClosure &&
      !state?.dependencies.length && !result.root.query && state?.status!=='cancelled';
    const running=state?.status==='running'||result.root.relay?.state==='running'||result.root.relay?.state==='queued';
    const label=result.done?'已完成':result.root.label;
    return [{task,source,owner,personal,state,running,done:result.done,label,goal:result.root.goal,reviewArtifact:reviewableArtifact(result)}];
  });
  return {
    groups:groups.map(group=>{
      const tasks=rows.filter(row=>row.task.subprojectId===group.id);
      return {...group,tasks,total:tasks.length,done:tasks.filter(row=>row.done).length,
        running:tasks.filter(row=>!row.done&&row.running).length};
    }),
    loose:rows.filter(row=>!row.task.subprojectId||!ids.has(row.task.subprojectId)),
  };
}
