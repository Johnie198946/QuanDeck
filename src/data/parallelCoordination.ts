import type {ParallelMember,parallelView} from './parallelTask';
import type {RuntimeDriver} from './runtimeContracts';
import type {Snapshot,Task} from './types';

type View=NonNullable<ReturnType<typeof parallelView>>;
const normalized=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
const pathKey=(s:string)=>s.normalize('NFC').replace(/\\/g,'/').replace(/^\.\//,'').toLowerCase();
const files=(s:string)=>[...new Set(Array.from(s.matchAll(/(?:[a-zA-Z\d_@./-]+|[\p{L}\d_@./-]+)\.[a-z][\da-z]{0,10}(?![\da-z])/giu),
  m=>pathKey(m[0])))];
const sameFile=(a:string,b:string)=>a===b||a.endsWith('/'+b)||b.endsWith('/'+a);
const reference=(t:Task)=>[t.originalTitle||t.title,...(t.inputs??[]).filter(i=>!i.autoReviewCheckpointId).map(i=>i.text)].join('\n');
const reviewOnly=(s:string)=>/^(?:独立)?(?:[复核审]查|核实|核对|复核|审阅|只读|检查|review\b|audit\b)/iu.test(s.trim());

/** Compare a task only with open work in this project. Do not copy other tasks'
 * text, private conversations, attachments or access grants into the prompt. */
export function projectOverlap(project:Snapshot,task:Task,extra='') {
  const title=normalized(task.originalTitle||task.title);
  const wanted=files(reference(task)+'\n'+extra);
  const matches=new Set<string>();
  for (const other of Object.values(project.tasks)) {
    if (other.id===task.id || other.manualClosure || other.completion || project.deletedTasks?.[other.id] ||
        project.collaboration?.tasks[other.id]?.archived || !other.sessionIds.some(id=>{
          const session=project.sessions[id];
          return session && !session.linkedAsHistory && session.taskId===other.id &&
            session.runtime?.projectId===project.project.id && session.runtime.taskId===other.id &&
            session.runtime.purpose==='execution' && !['failed','cancelled','archived'].includes(session.status);
        })) continue;
    if (title.length>=4 && title===normalized(other.originalTitle||other.title)) matches.add('相同目标');
    const busy=files([reference(other),...other.parallel?.members.map(m=>m.instruction)??[]].join('\n'));
    for(const name of wanted) if (busy.some(n=>sameFile(n,name))) matches.add(name);
  }
  return [...matches].slice(0,32);
}

export function projectOverlapHint(matches:string[]) {
  return matches.length ? '项目内已有相关任务在执行，重叠项为 '+JSON.stringify(matches)+'。请核对现有进度，优先补足差异与复核，保留并行中的版本，避免重复修改或重复对外操作。':'';
}

export function adjustAssignments(project:Snapshot,task:Task,members:ParallelMember[]) {
  for (const [i,row] of members.entries()) {
    const earlier=members.slice(0,i);
    const paths=files(row.instruction);
    const duplicate=earlier.find(prior=>normalized(prior.instruction)===normalized(row.instruction) ||
      !reviewOnly(prior.instruction) && !reviewOnly(row.instruction) &&
      files(prior.instruction).some(path=>paths.some(n=>sameFile(path,n))));
    const adjustment=duplicate ? '这部分与第 '+(earlier.indexOf(duplicate)+1)+' 份分工重复。改为独立复核，查找反例和遗漏，给出可验证的修正建议，避免重复交付或修改同一份原件。':'';
    const hint=projectOverlapHint(projectOverlap(project,task,row.instruction));
    if (hint || adjustment) row.adjustment=[hint,adjustment].filter(Boolean).join('\n');
    else delete row.adjustment;
  }
}

/** Compare native paths after the source turns have stopped. Unavailable
 * evidence stays explicit. Never treat a matching filename as identical content. */
export async function reviewOutputs(driver:RuntimeDriver,projectId:string,taskId:string,view:View) {
  const outputs=await Promise.all(view.rows.map(async ({session,source,member},i)=>{
    const rt=session?.runtime;
    if (!source || !rt?.taskWorkspace || !driver.inspectParallelOutputs) return;
    const {names,incomplete}=await driver.inspectParallelOutputs({projectId,taskId,memberId:member.id,groupId:view.group.id,
      runId:source.runId,dispatchId:rt.dispatchId});
    return {来源:i+1,变动文件:names,清单不完整:incomplete};
  }));
  const index=new Map<string,Set<number>>();
  for (const output of outputs) if(output) for (const name of output.变动文件) {
    const key=pathKey(name);
    if (!index.has(key)) index.set(key,new Set());
    index.get(key)!.add(output.来源);
  }
  const overlaps=[...index].filter(([,members])=>members.size>1).map(([name,sources])=>({文件:name,来源:[...sources]}));
  const detail=outputs.some(Boolean)?[
    '已停止分工的文件清单如下。同名文件需比对内容，保留各自独有的修改并验证整合结果。清单不完整时请检查原分工目录。',
    JSON.stringify({产出:outputs.filter(Boolean),重叠:overlaps}),
  ].join('\n'):'';
  return {detail,overlaps:overlaps.map(o=>o.文件)};
}
