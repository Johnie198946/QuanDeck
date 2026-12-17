import type {KnowledgeLibrary} from '../knowledgeNotes';
import {dayBounds} from '../timeline';
import type {Snapshot} from '../types';
import {workReport} from '../workReport';
import {collectTripSources, projectTripNote} from './projectSpaceCollection';

interface RecapEvidence {
  ref: string;
  at: string;
  title: string;
  detail: string;
  noteRef?: string;
}

/** Supplement the desktop activity archive with the same dated facts as 工作汇报.
 * No private memos, raw execution streams, file contents or undated current status. */
export function dailyRecapEvidence(day: string, zone: string, library: KnowledgeLibrary, projects: Snapshot[]) {
  const [from, until] = dayBounds(day, zone);
  const evidence: RecapEvidence[] = [];
  const within = (at: string) => Date.parse(at) >= from && Date.parse(at) < until;
  const active = projects.filter(project => !project.project.deletedAt);
  for (const row of workReport(active, library.notes, undefined, day, day, zone, true)) {
    if (!row.at || !row.project) continue;
    // Task creation, schedule, note, submission and review are already archived with stable refs.
    const kind = row.kind === 'decision' ? '已确认的决定'
      : row.action === 'reply' ? '任务公开回复'
      : row.kind === 'done' && row.progressSource === 'status' ? '人工完成'
      : row.kind === 'block' ? (row.action === 'waiting' ? '等待用户回应' : '执行受阻')
      : row.kind === 'progress' && row.progressSource && !['schedule','todo'].includes(row.progressSource)
        ? '任务进展' : undefined;
    if (!kind) continue;
    const prefix = row.task ? 'task:' + row.project + ':' + row.task : 'project:' + row.project;
    const detail = row.kind === 'block' && !row.action && !row.progressSource ? '' : row.detail;
    evidence.push({ref: prefix + ':event:' + row.id, at: row.at, title: row.title,
      detail: [kind, detail, ...(row.nextSteps ?? []).map(step => '下一步 ' + step)].filter(Boolean).join(' · '),
      ...(row.note && {noteRef:'note:' + row.note})});
  }
  for (const snapshot of active) {
    const id = snapshot.project.id;
    const note = projectTripNote(library, id);
    // Saving yesterday's answer today is an action today. Its content is
    // reference material, never proof of a new decision, delivery or booking.
    if (note?.projectCollectionTimes && Object.values(note.projectCollectionTimes).some(within)) {
      for (const source of collectTripSources(library, id, snapshot)) {
        if (source.kind === 'note') continue; // Filed excerpts carry their own dates.
        const key = source.kind === 'result' ? 'result:' + source.sourceId : source.sourceId;
        const at = note.projectCollectionTimes[key];
        if (!at || !within(at)) continue;
        evidence.push({ref:'project:' + id + ':saved:' + key, at,
          title:source.title || snapshot.project.name, noteRef:'note:' + note.id,
          detail:(source.kind === 'result' ? '收藏任务成果' : '收藏项目回复') + '（仅供参考） · ' + source.text});
      }
    }
    const guide = note?.projectOutcome;
    if (guide && note && within(guide.at)) {
      evidence.push({ref:'project:' + id + ':outcome:' + guide.id, at:guide.at,
        title:guide.title || snapshot.project.name, detail:(guide.reviewPending ? '成果笔记更新待确认 · ' : '成果笔记已更新 · ') + guide.body,
        noteRef:'note:' + note.id});
    }
    for (const release of snapshot.integration?.versions ?? []) {
      if (release.purpose === 'project_spec' || !within(release.at)) continue;
      evidence.push({ref:'project:' + id + ':version:' + release.id, at:release.at, title:release.title,
        detail:'正式发布 · ' + release.sections.map(section => section.title + ' ' + section.body.slice(0,160)).join(' · ')});
    }
    const ledger = snapshot.collaboration;
    for (const event of ledger?.events ?? []) {
      if (event.type !== 'relay_reply_confirmed' || !event.taskKey || !within(event.at)) continue;
      const task = ledger && snapshot.tasks[ledger.tasks[event.taskKey]?.taskId];
      if (!task || task.id.startsWith('planning:')) continue;
      evidence.push({ref:'task:' + id + ':' + task.id + ':event:' + event.id, at:event.at,
        title:task.title, detail:'用户确认了任务回复，交付及验收状态另看成果记录'});
    }
    const submissions = new Set(ledger?.submissions.map(item => item.artifactId));
    const submitted = new Set(ledger?.artifacts.filter(item => submissions.has(item.id)).map(item => item.outputId));
    for (const output of Object.values(snapshot.outputs ?? {})) {
      if (output.status !== 'published' || !snapshot.tasks[output.taskId] || submitted.has(output.id) || !within(output.updatedAt)) continue;
      evidence.push({ref:'task:' + id + ':' + output.taskId + ':output:' + output.id,
        at:output.updatedAt, title:output.title, detail:'已发布任务成果 · ' + output.body});
    }
  }
  return evidence;
}
