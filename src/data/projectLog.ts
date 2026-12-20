import {deletedWork} from './projections/visibleWork';
import {isBusinessTask} from './projectWorkflow';
import {isDiscarded} from './taskClosure';
import {optionalDate} from './projectPlanning';
import type {Snapshot} from './types';

export const logKinds={risk:'风险',issue:'问题',decision:'决策',change:'变更'} as const;
export type LogKind=keyof typeof logKinds;
export type ProjectLogFields={
  kind:LogKind;
  subject:string;
  taskId?:string;
  owner:string;
  due?:string;
  impact:string;
  action:string;
};
export type ProjectLogEntry=ProjectLogFields & {id:string;eventId:string;at:string;resolution?:string};
export type ProjectLogEdit={kind:'log';expectedRevision:number;id:string} & (
  | {operation:'save';fields:ProjectLogFields;previousEventId?:string}
  | {operation:'resolve';resolution:string;fields?:ProjectLogFields;previousEventId:string}
  | {operation:'reopen';previousEventId:string}
);

/** Revisions stay in the same order as the plan changes. The latest revision
 * owns the open/closed state. Resolving a decision cannot settle a task. */
export function currentProjectLog(snapshot:Snapshot) {
  const items=new Map<string,ProjectLogEntry>();
  for(const entry of snapshot.projectPlanning?.log??[])items.set(entry.id,entry);
  return [...items.values()].filter(row=>!deletedWork(snapshot,row.taskId)).sort((a,b)=>Number(!!a.resolution)-Number(!!b.resolution)||
    (a.due||'9999').localeCompare(b.due||'9999')||b.at.localeCompare(a.at));
}

function field(input:string,label:string,max:number,optional=false) {
  if(typeof input!=='string'||input.length>max||!optional&&!input.trim())
    throw Error('请填写'+label+'，最多 '+max+' 字。');
  return input.trim();
}

export function recordProjectLog(snapshot:Snapshot,edit:ProjectLogEdit,eventId:string,at:string) {
  const planning=snapshot.projectPlanning;
  if(!planning||typeof edit.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(edit.id))throw Error('跟踪记录无效。');
  const previous=planning.log?.slice().reverse().find(row=>row.id===edit.id);
  if(previous?.eventId!==edit.previousEventId)throw Error('记录已变化，请重新打开。');
  const identity={id:edit.id,eventId,at};
  let next:ProjectLogEntry;
  if(edit.operation==='save'||edit.operation==='resolve'&&edit.fields&&previous){
    if(previous?.resolution)throw Error('请先重新打开这条记录。');
    const data=edit.fields;
    if(!data||typeof data.kind!=='string'||!Object.prototype.hasOwnProperty.call(logKinds,data.kind))throw Error('请选择记录类型。');
    if(data.taskId!==undefined && (typeof data.taskId!=='string'||!Object.prototype.hasOwnProperty.call(snapshot.tasks,data.taskId)
      ||!isBusinessTask(snapshot,data.taskId)||snapshot.collaboration?.tasks[data.taskId]?.archived
      ||isDiscarded(snapshot.tasks[data.taskId].manualClosure)))
      throw Error('关联任务已移除，请重新选择。');
    if(data.due!==undefined&&typeof data.due!=='string')throw Error('请填写有效日期。');
    next={...identity,kind:data.kind,subject:field(data.subject,'事项',160),owner:field(data.owner,'跟进人',80,true),
      due:optionalDate(data.due),taskId:data.taskId,impact:field(data.impact,'影响范围',600,true),
      action:field(data.action,'应对措施',600,true)};
    if(edit.operation==='resolve')next.resolution=field(edit.resolution,'处理结果',1000);
  }else if(edit.operation==='resolve'&&previous&&!previous.resolution){
    next={...previous,...identity,resolution:field(edit.resolution,'处理结果',1000)};
  }else if(edit.operation==='reopen'&&previous?.resolution){
    next={...previous,...identity,resolution:undefined};
  }else throw Error('这条记录的状态已变化。');
  (planning.log??=[]).push(next);
  return next;
}
