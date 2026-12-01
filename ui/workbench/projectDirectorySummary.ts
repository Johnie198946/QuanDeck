import type {ChatNote} from '../../src/data/projectChatRecords';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import {readAnalysisCard} from './analysisRecord';
import {readableNoteLines} from './libraryText';

function analyzedBackground(body:string) {
  const lines=body.split(/\r?\n/u);
  const start=lines.findIndex(line=>line.trim()==='## 项目背景');
  if(start<0)return '';
  const end=lines.findIndex((line,index)=>index>start && /^##\s/u.test(line.trim()));
  return readableNoteLines(lines.slice(start+1,end<0?undefined:end).join('\n')).join(' ');
}

export function directorySummary(snapshot: Snapshot, note?: KnowledgeNote) {
  const understanding=snapshot.project.understanding?.summary?.trim();
  if(understanding)return {text:understanding};
  const liveNote=note?.archivedAt?undefined:note as ChatNote|undefined;
  const analysis=liveNote && readAnalysisCard(liveNote)?.record;
  if(analysis && analysis.engine!=='local') {
    const text=analyzedBackground(liveNote.body);
    if(text)return {text};
  }
  const tasks=Object.values(snapshot.tasks).filter(task=>task.noteIntakeRequested);
  const entries=tasks.map(task=>liveNote?.projectTaskIntakes?.[task.id]);
  const latest=entries.filter(entry=>entry?.status==='ready' && entry.report?.background)
    .sort((a,b)=>b!.at.localeCompare(a!.at))[0];
  if(latest?.report?.background) {
    const text=readableNoteLines(latest.report.background).join(' ');
    if(text)return {text};
  }
  return {text:'',pending:tasks.length>0 && entries.some(entry=>!entry||entry.status==='working')};
}
