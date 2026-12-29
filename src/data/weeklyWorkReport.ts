import {recordSummary} from './reportRecords';
import {showsProgress as isProgress} from './reportReview';
import { nextDate } from './timeline';
import { weeklyFactLabels, type WeeklyFact, type WeeklyKind } from './weeklyWorkFacts';

export { weeklyFactLabels, weeklyWorkFacts, type WeeklyFact, type WeeklyKind } from './weeklyWorkFacts';

export interface WeeklySeries {
  label: string;
  values: number[];
  evidence: WeeklyFact[];
  points?: WeeklyFact[][];
}

export interface WeeklyCard {
  kind: 'delivery' | 'agenda' | 'progress' | 'continuity' | 'blockers' | 'taskFlow' | 'direction';
  title: string;
  conclusion: string;
  action?: string;
  evidence: WeeklyFact[];
  series: WeeklySeries[];
  labels?: string[];
}

export interface WeeklyRecommendation {
  kind: 'continue' | 'reduce' | 'priority' | 'rethink' | 'defer';
  label: string;
  title: string;
  reason: string;
  evidence: WeeklyFact[];
}

export interface WeeklyReport {
  summary: string[];
  metrics?: { label: string; value: number; evidence: WeeklyFact[] }[];
  cards: WeeklyCard[];
  recommendations: WeeklyRecommendation[];
}

function uniqueBy(rows: WeeklyFact[], key: (row: WeeklyFact) => string) {
  const unique = new Map<string, WeeklyFact>();
  for (const row of rows) {
    const id = key(row);
    if (!unique.has(id)) unique.set(id, row);
  }
  return [...unique.values()];
}

const taskKey = (row: WeeklyFact) => JSON.stringify([row.project, row.task]);
const scopeKey = (row: WeeklyFact) => JSON.stringify([row.project, row.task, row.item]);
const dated = (row: WeeklyFact) => Date.parse(row.at ?? row.date);
const isCompletion = (row: WeeklyFact) => row.weeklyKind === 'completed' && !row.manual && !row.discarded;
const isIssue = (row: WeeklyFact) => ['failed', 'waiting', 'blocked', 'returned', 'repair'].includes(row.weeklyKind);
const isDirection = (row: WeeklyFact) => ['plan', 'input', 'spec', 'decision', 'withdrawn', 'note', 'canvas'].includes(row.weeklyKind);

function byProject(rows: WeeklyFact[]) {
  const projects = new Map<string, WeeklyFact[]>();
  for (const row of rows) {
    if (!row.project) continue;
    const group = projects.get(row.project) ?? [];
    group.push(row);
    projects.set(row.project, group);
  }
  return [...projects.values()].sort((a, b) => b.length - a.length || (a[0].projectName ?? '').localeCompare(b[0].projectName ?? '', 'zh-CN'));
}

function series(label: string, points: WeeklyFact[][], cumulative = false): WeeklySeries {
  let count = 0;
  return { label, points, evidence: points.flat(), values: points.map(point => cumulative ? (count += point.length) : point.length) };
}

function deliveryCard(rows: WeeklyFact[]): WeeklyCard | undefined {
  const deliveryRows = rows.filter(row => isCompletion(row) || ['submitted', 'accepted', 'todoCompleted'].includes(row.weeklyKind));
  const categories = [
    { label: '任务完成', rows: uniqueBy(deliveryRows.filter(row => row.task && isCompletion(row)), taskKey) },
    { label: '成果提交', rows: uniqueBy(deliveryRows.filter(row => row.weeklyKind === 'submitted' && row.delivery), row => JSON.stringify([row.project, row.delivery])) },
    { label: '验收通过', rows: uniqueBy(deliveryRows.filter(row => row.weeklyKind === 'accepted' && row.delivery), row => JSON.stringify([row.project, row.delivery])) },
    { label: '个人待办完成', rows: deliveryRows.filter(row => row.weeklyKind === 'todoCompleted') },
  ].filter(column => column.rows.length);
  if (!categories.length) return;
  const source = categories.flatMap(column => column.rows);
  const personal = source.filter(row => row.weeklyKind === 'todoCompleted' && !row.project);
  const groups = [...byProject(source), ...(personal.length ? [personal] : [])];
  return {
    kind: 'delivery', title: '本周交付',
    conclusion: categories.map(column => column.label + ' ' + column.rows.length + ' 项').join('，') + '。',
    action: categories.some(column => column.label === '成果提交')
      ? '核对已提交成果的逐项验收记录。' : '查看原记录中的完成事项和通过版本。',
    labels: categories.map(column => column.label), evidence: uniqueBy(source, row => row.id),
    series: groups.map(project => series(project[0].projectName ?? '个人待办',
      categories.map(column => column.rows.filter(row => row.project === project[0].project)))),
  };
}

function agendaCard(rows: WeeklyFact[]): WeeklyCard | undefined {
  const evidence = rows.filter(row=>row.todoId || row.planId || row.kind==='schedule');
  if (!evidence.length) return;
  return {kind:'agenda', title:'日程待办', conclusion:recordSummary(evidence)+'。',
    action:'按记录时间查看进展、安排和完成情况。', evidence, series:[]};
}

function progressCard(rows: WeeklyFact[]): WeeklyCard | undefined {
  const evidence = rows.filter(row => row.project && isProgress(row));
  if (!evidence.length) return;
  const projects = new Set(evidence.map(row => row.project)).size;
  const taskCount = uniqueBy(evidence.filter(row => row.task), taskKey).length;
  return {
    kind: 'progress', title: '项目推进',
    conclusion: projects + ' 个项目有推进记录' + (taskCount ? '，涉及 ' + taskCount + ' 项任务。' : '。'),
    action: '从项目的最新推进记录核对下一项交付。', evidence, series: [],
  };
}

function continuityCard(rows: WeeklyFact[], days: string[]): WeeklyCard | undefined {
  const evidence = rows.filter(row => row.project && row.task && isProgress(row));
  const projectSeries = byProject(evidence).map(project => series(project[0].projectName ?? '项目',
    days.map(day => uniqueBy(project.filter(row => row.date === day), taskKey))));
  if (!projectSeries.length) return;
  const activeDays = new Set(evidence.map(row => row.date)).size;
  return {
    kind: 'continuity', title: '项目推进日历', conclusion: '本周有 ' + activeDays + ' 天留下项目推进记录。',
    action: '查看各项目的推进日期和当天交付。', evidence, labels: days, series: projectSeries,
  };
}

function blockersCard(rows: WeeklyFact[]): WeeklyCard | undefined {
  const evidence = rows.filter(isIssue);
  if (!evidence.length) return;
  const breakdown: WeeklyKind[] = ['waiting', 'blocked', 'failed', 'returned', 'repair'];
  const descriptions = breakdown.flatMap(kind => {
    const count = evidence.filter(row => row.weeklyKind === kind).length;
    return count ? [weeklyFactLabels[kind] + ' ' + count + ' 条'] : [];
  });
  return {
    kind: 'blockers', title: '执行阻力', conclusion: '本周记录到 ' + descriptions.join('、') + '。',
    action: '从原记录核对等待是否解除，以及退回要求是否已经处理。',
    evidence, series: [],
  };
}

function flowCard(rows: WeeklyFact[], days: string[]): WeeklyCard | undefined {
  const root = rows.filter(row => row.task && !row.item);
  const chronologically = [...root].sort((a, b) => dated(a) - dated(b));
  const seriesKinds: { label: string; rows: WeeklyFact[] }[] = [
    { label: '新增', rows: uniqueBy(chronologically.filter(row => row.weeklyKind === 'created'), taskKey) },
    { label: '完成', rows: uniqueBy(chronologically.filter(isCompletion), taskKey) },
    { label: '重开', rows: chronologically.filter(row => row.weeklyKind === 'reopened') },
    { label: '取消', rows: chronologically.filter(row => row.weeklyKind === 'cancelled') },
    { label: '结束', rows: chronologically.filter(row => row.weeklyKind === 'closed') },
  ].filter(column => column.rows.length);
  if (!seriesKinds.length) return;
  return {
    kind: 'taskFlow', title: '任务变化', conclusion: seriesKinds.map(({ label, rows: facts }) =>
      label + ' ' + facts.length + (label === '新增' || label === '完成' ? ' 项' : ' 次')).join('，') + '。',
    action: '核对新增和重开的任务中哪些需要延续到下一周。',
    evidence: seriesKinds.flatMap(column => column.rows), labels: days,
    series: seriesKinds.map(column => series(column.label, days.map(day => column.rows.filter(row => row.date === day)), true)),
  };
}

function directionCard(rows: WeeklyFact[]): WeeklyCard | undefined {
  const evidence = rows.filter(isDirection).sort((a, b) => dated(a) - dated(b));
  if (!evidence.length) return;
  const noteCount = uniqueBy(evidence.filter(row => row.note && row.weeklyKind === 'note'), row => row.note!).length;
  const plans = evidence.filter(row => row.weeklyKind === 'plan').length;
  const inputs = evidence.filter(row => row.weeklyKind === 'input').length;
  const requirements = evidence.filter(row => row.weeklyKind === 'spec').length;
  const decisions = evidence.filter(row => row.weeklyKind === 'decision' || row.weeklyKind === 'withdrawn').length;
  const canvases = uniqueBy(evidence.filter(row => row.weeklyKind === 'canvas'), row => row.note ?? row.id).length;
  return {
    kind: 'direction', title: '思路与需求变化', conclusion: [
      noteCount && noteCount + ' 条笔记有内容变化', plans && '计划记录 ' + plans + ' 次', inputs && '记录要求 ' + inputs + ' 条', requirements && '需求修订 ' + requirements + ' 次',
      decisions && '确认或撤回决定 ' + decisions + ' 次', canvases && canvases + ' 个画布有归档记录',
    ].filter(Boolean).join('，') + '。',
    action: plans || inputs || requirements || decisions ? '按最新确认的要求核对后续交付。' : '打开原记录核对具体变化。',
    evidence, series: [],
  };
}

function nextWeek(rows: WeeklyFact[]): WeeklyRecommendation[] {
  const scoped = rows.filter(row => row.project && row.task);
  const ordered = [...scoped].sort((a, b) => dated(b) - dated(a));
  function matching(row: WeeklyFact, predicate: (other: WeeklyFact) => boolean) {
    return ordered.some(other => scopeKey(other) === scopeKey(row) && dated(other) > dated(row) && predicate(other));
  }
  const closes = (fact: WeeklyFact) => isCompletion(fact) || ['accepted', 'closed', 'cancelled'].includes(fact.weeklyKind);
  const active = ordered.filter(row => !matching(row, closes));
  const priority = active.find(row =>
    (row.ongoing && row.weeklyKind === 'waiting') || (['blocked', 'failed', 'returned'].includes(row.weeklyKind)
      && !matching(row, other => ['started', 'progress', 'submitted', 'reopened'].includes(other.weeklyKind))));
  const relevantReturn = active.filter(row => row.weeklyKind === 'returned' && row.delivery);
  const repeat = relevantReturn.find(row => relevantReturn.some(other => row.id !== other.id && row.delivery === other.delivery));
  const continued = active.find(row => ['progress', 'started', 'milestone'].includes(row.weeklyKind)
    && (!priority || scopeKey(priority) !== scopeKey(row)));
  const changed = active.find(row => ['spec', 'withdrawn'].includes(row.weeklyKind));
  const deferred = ordered.find(row => ['cancelled', 'closed'].includes(row.weeklyKind)
    && !matching(row, other => ['reopened', 'started', 'progress'].includes(other.weeklyKind)));
  const recommendation = (row: WeeklyFact, kind: WeeklyRecommendation['kind'], label: string, reason: string,
    evidence = [row]): WeeklyRecommendation => ({
    kind, label, title: [row.projectName, row.subprojectName, row.taskTitle ?? row.title].filter(Boolean).join(' · '), reason, evidence,
  });
  return [
    continued && recommendation(continued, 'continue', '继续做', '本周有实际推进，沿最近一条进展核对下一项交付。'),
    repeat && recommendation(repeat, 'reduce', '减少做', '同一成果有多次验收退回。先按退回意见核对当前版本，再决定是否重复提交。',
      relevantReturn.filter(row => row.delivery === repeat.delivery)),
    priority && recommendation(priority, 'priority', '优先解决',
      '本周记录了' + weeklyFactLabels[priority.weeklyKind] + '，先核对这条原记录和当前状态。'),
    changed && recommendation(changed, 'rethink', '重新判断', '本周修订了要求或撤回决定，按原记录复核交付范围。'),
    deferred && recommendation(deferred, 'defer', '暂时不做', '本周已记录取消或结束。确需恢复时，先由用户确认。'),
  ].filter((entry): entry is WeeklyRecommendation => !!entry);
}

export function weeklyWorkReport(rows: WeeklyFact[], start: string, end: string): WeeklyReport {
  rows = rows.filter(row => !row.privateMemo);
  const days: string[] = [];
  for (let day = start; day <= end && days.length < 7; day = nextDate(day)) days.push(day);
  const cards = [
    deliveryCard(rows), progressCard(rows), agendaCard(rows), continuityCard(rows, days), blockersCard(rows), flowCard(rows, days), directionCard(rows),
  ].filter((card): card is WeeklyCard => !!card);
  const recommendations = nextWeek(rows);
  const highlights = ['delivery', 'progress', 'agenda', 'taskFlow', 'direction', 'continuity'] as const;
  const main = highlights.flatMap(kind => cards.filter(card => card.kind === kind)).at(0);
  const blockers = cards.find(card => card.kind === 'blockers');
  const priority = recommendations.find(item => item.kind === 'priority') ?? recommendations[0];
  const metrics = [
    { label: '推进项目', evidence: uniqueBy(rows.filter(row => row.project && isProgress(row)), row => row.project!) },
    { label: '任务完成', evidence: uniqueBy(rows.filter(row => row.task && !row.item && isCompletion(row)), taskKey) },
    { label: '验收通过', evidence: uniqueBy(rows.filter(row => row.weeklyKind === 'accepted' && row.delivery), row => JSON.stringify([row.project, row.delivery])) },
  ].filter(item => item.evidence.length).map(item => ({ ...item, value: item.evidence.length }));
  const recorded = recordSummary(rows);
  return {
    cards, recommendations, metrics,
    summary: [
      main?.kind==='agenda' ? undefined : main?.conclusion,
      recorded && recorded + '。',
      blockers && blockers.conclusion !== main?.conclusion ? blockers.conclusion : undefined,
      priority && '下一步可关注 ' + priority.title + '。' + priority.reason,
    ].filter((line): line is string => !!line),
  };
}
