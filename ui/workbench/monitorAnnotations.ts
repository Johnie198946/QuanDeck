import { reviewDrafts } from './reviewDrafts';
import { createContext } from 'react';
import type { Snapshot } from '../../src/data/types';
import type { ProductAttention } from '../../src/data/productAttention';
import { taskKey } from '../../src/data/collaboration';

export type ReviewTarget = {row:ProductAttention; scope:string; submission?:string; artifact?:string; hash?:string; version?:number; output?:string; updated?:string};
export type Segment={part:string;start:number;end:number};
export type Anchor = {file:string; name:string; page:number; part:string; label:string; segments?:Segment[]; quote?:string; rect?:[number,number,number,number]};
export type ReviewMark = {id:string;anchor:Anchor;text:string;at:string;submitted?:boolean};
export const ReviewNotesContext=createContext('');
export const feedbackLimit=5000;
export function mergeMonitorFeedback(note:string,marks:string){
  return marks ? [note.trim(),'定位批注',marks].filter(Boolean).join('\n') : note;
}
export function feedbackOverflow(text:string) {
  const extra=text.trim().length-feedbackLimit;
  return extra>0 ? '本次内容超过 5000 字符上限 '+extra+' 个字符。请缩短回复、编辑定位批注，或取消部分批注的「随本次提交」。' : '';
}
export function targetFor(s:Snapshot,row:ProductAttention):ReviewTarget {
  const scope=taskKey(row.taskId??'',row.itemId), ledger=s.collaboration;
  const submission=ledger?.submissions.find(x=>x.id===ledger.tasks[scope]?.latestSubmissionId&&x.key===scope);
  const artifact=submission&&ledger?.artifacts.find(x=>x.id===submission.artifactId&&x.key===scope);
  const output=!artifact && Object.values(s.outputs??{}).filter(o=>o.status==='published'&&o.taskId===row.taskId&&(o.workItemId??'')===(row.itemId??'')).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0];
  return {row,scope,submission:submission?.id,artifact:artifact?.id,hash:artifact?.hash,version:artifact?.version,output:artifact?.outputId || (output?output.id:undefined),updated:output?output.updatedAt:undefined};
}
export function markKey(t:ReviewTarget) {
  return 'quandeck.preview.review.v1.'+JSON.stringify([t.row.projectId,t.scope,t.submission,t.artifact,t.hash,t.output,t.updated]);
}
export function readMarks(key:string):ReviewMark[] {
  const raw=reviewDrafts.getItem(key);if(!raw)return [];
  const data:unknown=JSON.parse(raw);if(!Array.isArray(data))throw Error('批注记录格式异常。');
  return data as ReviewMark[];
}
export function reviewMarkNote(rows:ReviewMark[], excluded?:ReadonlySet<string>){
  return rows.flatMap((r,i)=>r.submitted||excluded?.has(r.id)?[]:['['+(i+1)+'] '+r.anchor.name+' · '+r.anchor.label+(r.anchor.quote?'「'+r.anchor.quote+'」':'')+'：'+r.text]).join('\n');
}
