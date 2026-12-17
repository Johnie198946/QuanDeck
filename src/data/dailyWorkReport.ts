import {kindLabels, type ReportFact} from './workReport';

export const dailyHeadings = {
  delivered: '完成与交付',
  progress: '工作进展',
  decisions: '已确认的决定',
  attention: '需要跟进',
  next: '下一步',
  context: '其他记录',
} as const;
export type DailySection = keyof typeof dailyHeadings;
export type DailyTopic = {
  id: string; title: string; project?: string; label: string; section: DailySection;
  detail: string; rows: ReportFact[];
};
export type DailyReport = Record<DailySection, DailyTopic[]>;
export type DailyDraft = {summary: string; decisions: string; next: string};

export function dailyLabel(row: ReportFact) {
  if (row.discarded) return '已废止';
  if (row.manual) return '手动结束';
  if (row.action === 'plan') return '下一步';
  if (row.action === 'reply') return '任务回复';
  if (row.action === 'waiting') return '等待回应';
  if (row.action === 'created') return '新建任务';
  if (row.action === 'started') return '启动执行';
  if (row.kind === 'done' && row.todoId) return '待办完成';
  if (row.kind === 'decision') return '已确认';
  return kindLabels[row.kind];
}

// Keep the full multiline evidence on the source. Only the reading surface gets a short excerpt.
export function dailyExcerpt(text: string, limit = 128) {
  const plain = text.replace(/[\x60]{3}[^]*?[\x60]{3}/g, ' ')
    .replace(/^\s*(?:#{1,6}\s+|>\s+|[-*]\s+)/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1').replace(/\*\*|__|\x60/g, '')
    .replace(/\s+/g, ' ').trim();
  return plain.length <= limit ? plain : plain.slice(0, limit - 1).trimEnd() + '…';
}

const time = (row: ReportFact) => Date.parse(row.at || row.date) || 0;
const rank = {done: 7, accepted: 6, revision: 5, block: 4, submission: 3, progress: 2, decision: 1, request: 0, note: 0, idea: 0};
function latest(a: ReportFact, b: ReportFact) { return time(b) - time(a) || rank[b.kind] - rank[a.kind]; }
function isSignal(row: ReportFact) {
  return row.action !== 'plan' && row.action !== 'created' && row.action !== 'started' && !['request', 'note', 'idea'].includes(row.kind);
}
function subject(row: ReportFact) {
  if (row.task) return ['task', row.project, row.task, row.item];
  if (row.note) return ['note', row.note, row.todoId];
  return ['entry', row.id];
}
function groupBy(rows: ReportFact[], key: (row: ReportFact) => unknown[]) {
  const groups = new Map<string, ReportFact[]>();
  for (const row of rows) {
    const id = JSON.stringify(key(row));
    const values = groups.get(id) ?? [];
    values.push(row);
    groups.set(id, values);
  }
  return groups;
}

/** Keep the identities of tasks, outputs and replies until the last (presentation) grouping. */
export function dailyWorkReport(facts: ReportFact[], omitted: readonly string[] = []): DailyReport {
  const groups: DailyReport = {delivered: [], progress: [], decisions: [], attention: [], next: [], context: []};
  const topics = new Map<string, DailyTopic>();
  function add(section: DailySection, lead: ReportFact, rows: ReportFact[], detail: string, label = dailyLabel(lead)) {
    const title = lead.taskTitle || lead.title;
    const id = JSON.stringify([section, lead.project, lead.note, title.trim().replace(/\s+/g, ' '),
      section === 'decisions' || section === 'next' ? detail : undefined,...(lead.subproject?[lead.task]:[])]);
    if (omitted.includes(id)) return;
    const prior = topics.get(id);
    if (prior) {
      // A repeated request or a same-name task must never overwrite another source.
      prior.rows.push(...rows);
      return;
    }
    const topic = {id, section, title, label, project: lead.subprojectName?[lead.projectName,lead.subprojectName].join(' / '):lead.projectName, detail, rows: [...rows]};
    topics.set(id, topic);
    groups[section].push(topic);
  }

  function addSteps(plan: ReportFact) {
    for (const step of plan.nextSteps ?? []) {
      if (step.trim()) add('next', plan, [plan], dailyExcerpt(step), '下一步');
    }
  }
  const ordered = [...facts].sort(latest);
  for (const row of ordered) if (row.kind === 'decision') add('decisions', row, [row], dailyExcerpt(row.detail));
  const firstSignal = (rows: ReportFact[]) => rows.find(isSignal) ?? rows[0];
  const tasks = groupBy(ordered.filter(row => row.kind !== 'decision'), subject);
  const subjects = [...tasks.values()].flatMap(rows => {
    // A review only changes the state of the artifact it refers to. Keep the task-wide
    // context on the latest delivery so it appears once when opening the evidence.
    const deliveries = new Set(rows.map(row => row.delivery).filter(Boolean));
    if (deliveries.size < 2 || firstSignal(rows).kind === 'done') return [rows];
    const primary = deliveries.values().next().value;
    return [...groupBy(rows, row => [row.delivery ?? primary]).values()];
  });
  subjects.sort((a, b) => latest(firstSignal(a), firstSignal(b)));
  for (const rows of subjects) {
    const signals = rows.filter(isSignal);
    if (!signals.length) {
      const plan = rows.find(row => row.action === 'plan');
      if (plan) addSteps(plan);
      add('context', rows[0], rows, '');
      continue;
    }
    const lead = signals[0];
    const section = lead.kind === 'block' || lead.kind === 'revision' ? 'attention'
      : ['done', 'accepted', 'submission'].includes(lead.kind) ? 'delivered' : 'progress';
    const evidence = [lead, ...rows.filter(row => row !== lead)];
    const detail = (row: ReportFact) => {
      const body = row.detail.split('\n').filter(line => !/^(评审人|下一步|待解决|待完成) · /.test(line)).join('\n');
      if (/^(任务已标记完成|日程待办已完成)$/.test(body)) return '';
      return dailyExcerpt(body);
    };
    const backup = signals.find(row => (row.kind === 'progress' || row.kind === 'submission') &&
      (!lead.delivery || row.delivery === lead.delivery) && detail(row));
    const result = [lead.taskTitle && lead.title !== lead.taskTitle && lead.title,
      detail(lead) || (section === 'delivered' && backup ? detail(backup) : '')].filter(Boolean).join(' · ');
    add(section, lead, evidence, result);
    // Only use explicit actions from the most recent checkpoint/submission. Do not invent tomorrow's agenda.
    if (lead.discarded || lead.manual || lead.kind === 'done' || lead.kind === 'revision') continue;
    const plan = rows.find(row => (row.nextSteps || row.unresolved) && (!lead.delivery || lead.delivery === row.delivery));
    if (!plan) continue;
    addSteps(plan);
    if (lead.kind === 'submission') {
      const unresolved = (plan.unresolved ?? []).filter(step => step.trim());
      if (unresolved.length) add('attention', plan, [plan], dailyExcerpt(unresolved.join('，')), '待解决');
    }
  }
  for (const list of Object.values(groups)) list.sort((a, b) => latest(a.rows[0], b.rows[0]));
  return groups;
}

/** Plain text for sharing and the HTML body have exactly the same scope. */
export function dailyReportSections(model: DailyReport, draft: DailyDraft) {
  const sections: {heading?: string; lines: string[]}[] = [];
  if (draft.summary.trim()) sections.push({lines:[draft.summary.trim()]});
  for (const key of ['delivered', 'progress', 'decisions', 'attention', 'next'] as const) {
    const extra = key === 'decisions' ? draft.decisions : key === 'next' ? draft.next : '';
    if (!model[key].length && !extra.trim()) continue;
    const lines: string[] = [];
    sections.push({heading: key === 'decisions' && extra.trim() ? '判断与决定' : dailyHeadings[key], lines});
    if (extra.trim()) lines.push(extra.trim());
    for (const item of model[key]) {
      const prefix = item.project && item.project !== item.title ? item.project + ' · ' : '';
      lines.push('• ' + prefix + item.title + (key === 'next' ? '' : '（' + item.label + '）') +
        (item.detail ? '  ' + item.detail : ''));
    }
  }
  return sections;
}

export function dailyReportText(date: string, model: DailyReport, draft: DailyDraft) {
  const sections = dailyReportSections(model, draft);
  return ['工作日报 · ' + date, ...sections.map(({heading, lines}) =>
    [heading, ...lines].filter(Boolean).join('\n'))].join('\n\n');
}
