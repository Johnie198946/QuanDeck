import { useEffect, useState } from 'react';
import type { ActivityReview, DailyActivityRow, MonthlyActivityReport } from '../../data/activityReview';
import { desktopHost } from '../../integration/desktop';
import './activity-review.css';

const names = { home: '首页', notes: '帮你记', ideas: '帮你想', projects: '帮你管', search: '帮你找', monitor: '帮你盯' };
const actions: Record<string, string> = {
  edit: '编辑', add: '新建', remove: '删除', submit: '提交', open: '打开详情',
  picture: '插入图片', attachment: '插入附件', schedule: '新建日程', chat: '发送消息', run: '开始执行', other: '其他控件',
};

export function useActivityReview() {
  const [review, setReview] = useState<ActivityReview>();
  useEffect(() => {
    const host = desktopHost();
    if (!host?.readActivityReview) return;
    let active = true;
    function load() { void host?.readActivityReview?.().then(value => { if (active) setReview(value); }).catch(() => {}); }
    const dispose = host.onActivityReviewChange?.(load);
    load();
    return () => { active = false; dispose?.(); };
  }, []);
  return review;
}

export function ArchivedActivity({ rows }: { rows: DailyActivityRow[] }) {
  if (!rows.length) return null;
  return <section className="qh-archived-activity" aria-label="当日归纳">
    <h2>当日归纳</h2>
    <ul>{rows.map(row => <li key={row.id}>
      <strong>{row.title}</strong>
      {row.details.map(detail => <p key={detail}>{detail}</p>)}
      <small>{[...new Set(row.sources.map(source => names[source.module]))].join(' · ')}</small>
      <details><summary>查看来源</summary><ul>{row.sources.map(source => <li key={source.ref}>{names[source.module]} · {source.title}</li>)}</ul></details>
    </li>)}</ul>
  </section>;
}

export function ActivityMonth({ report }: { report: MonthlyActivityReport }) {
  return <details className="qh-activity-month">
    <summary>{report.month.replace('-', ' 年 ')} 月使用报告</summary>
    <div>
      <p>覆盖 {report.firstDay} 至 {report.date}（{report.trackedDays} 天）。共 {report.scheduled} 条登记日程，{report.completed} 条已完成。</p>
      {report.metrics.length > 0 && <>
        <div className="qh-activity-table"><table aria-label="功能使用统计">
          <thead><tr><th scope="col">功能</th><th scope="col">活跃停留</th><th scope="col">点击</th><th scope="col">工作记录</th><th scope="col">深／中／浅（天）</th></tr></thead>
          <tbody>{report.metrics.map(row => <tr key={row.module}>
            <th scope="row">{names[row.module]}</th><td>{Math.floor(row.seconds / 60)} 分 {row.seconds % 60} 秒</td><td>{row.clicks}</td>
            <td>{row.changes}</td><td>{row.deep}／{row.medium}／{row.shallow}</td>
          </tr>)}</tbody>
        </table></div>
        <details><summary>常用控件与统计口径</summary>
          {report.metrics.map(row => <p key={row.module}>{names[row.module]} · {row.controls.map(([id, count]) => {
            const [type, value] = id.split('.');
            return (type === 'nav' ? '导航到' + (names[value as keyof typeof names] ?? value) : (actions[value] ?? value)) + ' ' + count + ' 次';
          }).join('、') || '无点击记录'}</p>)}
          <p>深度使用指当天有工作记录，且活跃满 5 分钟或有 3 条以上记录。中度指其余有工作记录或活跃满 1 分钟的情况。其余有操作的日期计为浅度。窗口在前台且最近 1 分钟有操作时累计停留。</p>
        </details>
      </>}
      {report.work ? <dl>{([
        ['本月做了什么', report.work], ['做得好的地方', report.strengths],
        ['可以改进的地方', report.gaps], ['下月行动', report.next],
      ] as const).map(([title, value]) => <div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>
        : <p>当前覆盖日期内没有日程或使用记录。</p>}
    </div>
  </details>;
}
