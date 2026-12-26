import {projectGoal} from '../../src/data/projectGoal';
import type {ChatNote} from '../../src/data/projectChatRecords';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import {noteRequirement} from '../../src/data/noteRequirement';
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
  const pending=entries.some(entry=>!entry || entry.status==='working');
  const description=projectGoal(snapshot.project).goal;
  // Sending a passage can prefill the project goal. Keep the original quote in
  // its source note while a summary is being prepared, and keep custom goals.
  const quotedGoal=snapshot.project.goalSource!=='human' && !!description && pending && tasks.some(task=>task.inputs?.some(input=>{
    if(!input.noteSource && !/^note-[a-f0-9]{64}$/.test(input.id))return false;
    const separator=input.text.indexOf('\n');
    const passage=separator<0 ? input.text : input.text.slice(separator+1);
    return input.noteSource?.selection?.quote.trim()===description ||
      noteRequirement(passage,!!input.noteSource?.answerRef).goal.slice(0,2500).trim()===description;
  }));
  return {text:quotedGoal?'':description,pending};
}

/** The same description follows a folder into the overview. A goal explicitly
 * written by the user keeps its place when an analysis finishes later. */
export function projectIntroduction(snapshot:Snapshot,note?:KnowledgeNote) {
  const summary=directorySummary(snapshot,note);
  const waiting=!summary.text&&!!summary.pending;
  const goal=snapshot.project.goalSource==='human'?projectGoal(snapshot.project).goal:'';
  const description=waiting?'等待分析完成':summary.text;
  return {description,goal:goal||description,waiting:!goal&&waiting};
}
