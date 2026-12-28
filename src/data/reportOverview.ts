import type {DailyReport} from './dailyWorkReport';
import {showsProgress, taskCount} from './reportReview';
import {nextDate} from './timeline';
import type {ReportFact, ReportPeriod} from './workReport';

const sections = [
  ['delivered', '交付与完成', 'success'], ['progress', '工作进展', 'info'],
  ['decisions', '已确认决定', 'review'], ['attention', '需要跟进', 'warning'],
  ['next', '下一步', 'forest'], ['closed', '结束与废止', 'muted'],
] as const;

function dayOverview(day?: DailyReport) {
  const groups = sections.flatMap(([key, label, color]) => {
    const topics = (day?.[key] ?? []).filter(topic => topic.rows.some(row => !row.privateMemo));
    const rows = new Map(topics.flatMap(topic => topic.rows).filter(row => !row.privateMemo).map(row => [row.id, row]));
    return topics.length ? [{key, label, color, value: topics.length, rows: [...rows.values()]}] : [];
  });
  const total = groups.reduce((sum, item) => sum + item.value, 0);
  let offset = 0;
  const slices = groups.map(group => {
    const width = group.value * 100 / total;
    const slice = {...group, offset, width: groups.length > 1 ? width - Math.min(width / 4, 1.25) : 100};
    offset += width;
    return slice;
  });
  return {period:'day' as const, total, slices};
}

// The chart represents distinct project tasks with progress, not clicks,
// sessions, work hours or completion. A task may appear on several days.
export function reportOverview(period: ReportPeriod, start: string, end: string, through: string, rows: ReportFact[], day?: DailyReport) {
  if (period === 'day') return dayOverview(day);
  const eligible = rows.filter(row => row.date >= start && row.date <= through && row.date <= end &&
    row.project && row.task && !row.task.startsWith('planning:') && showsProgress(row));
  const days = [];
  for (let date = start; date <= end && days.length < 31; date = nextDate(date)) {
    const points = eligible.filter(row => row.date === date);
    const count = taskCount(points);
    const future = date > through;
    const label = date.slice(5).replace('-', '/') + (future ? ' 暂未统计' : ' 有推进记录的任务 ' + count + ' 项');
    days.push({date, count, future, label, rows: points});
  }
  return {period, days,
    total:taskCount(eligible), active:days.filter(day => day.count > 0).length,
    projects:new Set(eligible.map(row => row.project)).size,
    offset:(new Date(start + 'T12:00:00Z').getUTCDay() + 6) % 7,
    max:Math.max(1,...days.map(day => day.count))};
}

export type ReportOverview = ReturnType<typeof reportOverview>;
export const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
export const intensity = (value: number) => value >= 5 ? 3 : value >= 2 ? 2 : value;
