import type { ReactNode } from 'react';
import {
  weeklyFactLabels,
  type WeeklyCard,
  type WeeklyFact,
  type WeeklyReport,
} from '../../data/weeklyWorkReport';
import { Icon, type IconName } from '../ui/Icon';
import './weekly-report.css';

export type WeeklyFeedback = 'helpful' | 'inaccurate' | 'ignored';

type OpenEvidence = (rows: WeeklyFact[], button: HTMLButtonElement) => void;

type WeeklyReportViewProps = {
  model: WeeklyReport;
  summary?: string;
  open: OpenEvidence;
  feedback?: Partial<Record<WeeklyCard['kind'], WeeklyFeedback>>;
  onFeedback?: (kind: WeeklyCard['kind'], value: WeeklyFeedback) => void;
};

const cardIcons: Record<WeeklyCard['kind'], IconName> = {
  delivery: 'box',
  progress: 'chart',
  continuity: 'calendar',
  blockers: 'alert',
  taskFlow: 'list-bullets',
  direction: 'bulb',
};

const feedbackOptions: readonly { value: WeeklyFeedback; label: string; icon: IconName }[] = [
  { value: 'helpful', label: '有帮助', icon: 'thumb-up' },
  { value: 'inaccurate', label: '不准确', icon: 'thumb-down' },
  { value: 'ignored', label: '忽略', icon: 'close' },
];

const directionIcons = {
  continue: 'check-circle',
  reduce: 'rule',
  priority: 'alert',
  rethink: 'refresh',
  defer: 'pause',
} as const satisfies Record<WeeklyReport['recommendations'][number]['kind'], IconName>;

const shortDate = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) ? day.slice(5).replace('-', '/') : day;
const shortText = (text: string) => text.length > 84 ? text.slice(0, 83).trimEnd() + '…' : text;

function EvidenceButton({ rows, open, children, className, label }: {
  rows: WeeklyFact[];
  open: OpenEvidence;
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  if (!rows.length) return <span className={className}>{children}</span>;
  return <button type="button" className={className} aria-label={label}
    onClick={event => open(rows, event.currentTarget)}>{children}</button>;
}

function ActivityTable({ card, open }: { card: WeeklyCard; open: OpenEvidence }) {
  const labels = card.labels ?? [];
  const calendar = card.kind === 'continuity';
  const maximum = Math.max(1, ...card.series.flatMap(row => row.values));
  if (!labels.length || !card.series.length) return null;
  return <div className="qr-week-table-wrap">
    <table className="qr-week-table" data-calendar={calendar} aria-label={calendar ? '每日项目推进' : '各项目交付记录'}>
      <thead><tr><th scope="col">项目</th>{labels.map(label =>
        <th key={label} scope="col">{calendar ? shortDate(label) : label}</th>)}</tr></thead>
      <tbody>{card.series.slice(0, 5).map((row, index) => <tr key={row.label + ':' + index}>
        <th scope="row" title={row.label}>{row.label}</th>
        {labels.map((label, index) => {
          const value = row.values[index];
          const evidence = row.points?.[index] ?? row.evidence;
          return <td key={label} data-level={calendar && value ? Math.ceil(value / maximum * 4) : undefined}>
            {value > 0 && <EvidenceButton rows={evidence} open={open} className="qr-week-cell"
              label={row.label + ' ' + (calendar ? shortDate(label) + ' 推进 ' : label + ' ') + value + ' 项，查看证据'}>
              {value}
            </EvidenceButton>}
          </td>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}

function FlowChart({ card, open }: { card: WeeklyCard; open: OpenEvidence }) {
  const labels = card.labels ?? [];
  if (!labels.length || !card.series.length) return null;
  const maximum = Math.max(1, ...card.series.flatMap(row => row.values));
  const ticks = maximum > 1 ? [0, Math.ceil(maximum / 2), maximum] : [0, 1];
  const x = (index: number) => labels.length === 1 ? 196 : 34 + index / (labels.length - 1) * 324;
  const y = (value: number) => 110 - value / maximum * 91;
  return <div className="qr-week-trend">
    <EvidenceButton className="qr-week-trend-chart" rows={card.evidence} open={open} label="查看任务累计趋势证据">
      <svg viewBox="0 0 392 142" aria-hidden="true">
        {ticks.map(value => <g key={value}>
          <line className="qr-week-chart-grid" x1="30" x2="362" y1={y(value)} y2={y(value)}/>
          <text x="20" y={y(value)} dy=".32em" textAnchor="end">{value}</text>
        </g>)}
        {labels.map((label, index) => <text key={label} x={x(index)} y="133" textAnchor="middle">{shortDate(label)}</text>)}
        {card.series.map((row, index) => <g key={row.label + ':' + index} className="qr-week-chart-line" data-line={index}>
          <polyline points={row.values.map((value, offset) => x(offset) + ',' + y(value)).join(' ')}/>
          {row.values.map((value, offset) => <circle key={labels[offset]} cx={x(offset)} cy={y(value)} r="3.5"/>)}
        </g>)}
      </svg>
    </EvidenceButton>
    <ul className="qr-week-trend-legend">{card.series.map((row, index) =>
      <li key={row.label + ':' + index}><EvidenceButton rows={row.evidence} open={open} className="qr-week-series">
        <span className="qr-week-legend-mark" data-line={index} aria-hidden="true"/>
        {row.label} <strong>{row.values.at(-1)}</strong>
      </EvidenceButton></li>)}</ul>
  </div>;
}

function EvidenceTimeline({ card, open }: { card: WeeklyCard; open: OpenEvidence }) {
  const direction = card.kind === 'direction';
  const visible = direction ? card.evidence.slice(-4) : card.evidence.slice(0, 3);
  return <ol className="qr-week-timeline">{visible.map(row =>
    <li key={row.id}>
      <EvidenceButton rows={[row]} open={open} className="qr-week-timeline-point">
        <time dateTime={row.date}>{shortDate(row.date)}</time>
        <span className="qr-week-timeline-copy">
          <span><strong>{row.title}</strong><small>{[row.projectName !== row.title && row.projectName, weeklyFactLabels[row.weeklyKind]].filter(Boolean).join(' · ')}</small></span>
          {direction && (row.before || row.after)
            ? <span className="qr-week-change">
              {row.before && <span><small>{row.after ? '原' : '删除'}</small>{shortText(row.before)}</span>}
              {row.after && <span><small>{row.before ? '改为' : '新增'}</small>{shortText(row.after)}</span>}
            </span>
            : row.detail && <span className="qr-week-detail">{shortText(row.detail)}</span>}
        </span>
      </EvidenceButton>
    </li>)}</ol>;
}

const durationText = (minutes: number) => minutes < 1 ? '少于 1 分钟'
  : minutes < 60 ? Math.round(minutes) + ' 分钟'
    : minutes < 1440 ? (minutes / 60).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' 小时'
      : (minutes / 1440).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' 天';

function BlockerChart({ card, open }: { card: WeeklyCard; open: OpenEvidence }) {
  const timed = card.evidence.flatMap(row => row.durationMinutes && row.durationMinutes > 0
    ? [{ row, minutes: row.durationMinutes }] : []).sort((a, b) => b.minutes - a.minutes);
  if (!timed.length) return <EvidenceTimeline card={card} open={open}/>;
  const maximum = timed[0].minutes;
  const other = card.evidence.find(row => !(row.durationMinutes && row.durationMinutes > 0));
  return <div>
    <ul className="qr-week-blockers">{timed.slice(0, 4).map(({ row, minutes }) =>
      <li key={row.id}><EvidenceButton rows={[row]} open={open} className="qr-week-blocker">
        <span><strong>{row.title}</strong><small>{weeklyFactLabels[row.weeklyKind]}</small></span>
        <meter max={maximum} value={minutes} aria-hidden="true"/>
        <span>{durationText(minutes)}{row.ongoing && <small>截至本期</small>}</span>
      </EvidenceButton></li>)}</ul>
    {other && <EvidenceTimeline card={{ ...card, evidence: [other] }} open={open}/>}
  </div>;
}

function CardChart({ card, open }: { card: WeeklyCard; open: OpenEvidence }) {
  switch (card.kind) {
    case 'delivery':
    case 'continuity': return <ActivityTable card={card} open={open}/>;
    case 'taskFlow': return <FlowChart card={card} open={open}/>;
    case 'blockers': return <BlockerChart card={card} open={open}/>;
    default: return <EvidenceTimeline card={card} open={open}/>;
  }
}

export function WeeklyReportView({ model, summary, open, feedback, onFeedback }: WeeklyReportViewProps) {
  const cards = model.cards.filter(card => feedback?.[card.kind] !== 'ignored');
  const suppressed = model.cards.filter(card => feedback?.[card.kind] === 'ignored');
  const summaryLines = summary?.trim() ? [summary.trim()] : model.summary;
  const metrics = model.metrics ?? [];
  if (!cards.length && !suppressed.length && !summaryLines.length && !model.recommendations.length) return null;
  return <div className="qr-week-view">
    {summaryLines.length > 0 && <section className="qr-week-overview" aria-labelledby="qr-week-summary">
      <h2 id="qr-week-summary">本周总结</h2>
      <div>{summaryLines.map((line, index) => <p key={index}>{line}</p>)}</div>
      {metrics.length > 0 && <ul className="qr-week-metrics">{metrics.map(metric =>
        <li key={metric.label}><EvidenceButton rows={metric.evidence} open={open} className="qr-week-metric">
          <strong>{metric.value}</strong><span>{metric.label}</span>
        </EvidenceButton></li>)}</ul>}
    </section>}
    {cards.length > 0 && <div className="qr-week-grid">
      {cards.map(card => <section className="qr-week-card" key={card.kind} aria-labelledby={'qr-week-' + card.kind}>
        <h3 id={'qr-week-' + card.kind}><Icon name={cardIcons[card.kind]} size={19}/>{card.title}</h3>
        <EvidenceButton rows={card.evidence} open={open} className="qr-week-conclusion">{card.conclusion}</EvidenceButton>
        <div className="qr-week-plot"><CardChart card={card} open={open}/></div>
        {card.action && <p className="qr-week-action"><Icon name="arrow-right" size={16}/><span>{card.action}</span></p>}
        <footer className="qr-week-card-footer">
          <EvidenceButton rows={card.evidence} open={open} className="qr-week-source"><Icon name="link" size={15}/>查看记录</EvidenceButton>
          {onFeedback && <div className="qr-week-feedback" role="group" aria-label={card.title + '反馈'}>
            {feedbackOptions.map(({ value, label, icon }) =>
              <button key={value} type="button" aria-label={label} title={label} aria-pressed={feedback?.[card.kind] === value}
                onClick={() => {
                  onFeedback(card.kind, value);
                  if (value === 'ignored') requestAnimationFrame(() => document.getElementById('qr-week-ignored')?.focus());
                }}><Icon name={icon} size={15}/></button>)}
          </div>}
        </footer>
      </section>)}
    </div>}
    {suppressed.length > 0 && onFeedback && <details className="qr-week-suppressed"><summary id="qr-week-ignored">已忽略的洞察</summary>
      <ul>{suppressed.map(card => <li key={card.kind}><span>{card.title}</span>
        <button type="button" onClick={() => {
          onFeedback(card.kind, 'ignored');
          requestAnimationFrame(() => document.getElementById('qr-week-' + card.kind)?.parentElement
            ?.querySelector<HTMLButtonElement>('.qr-week-conclusion')?.focus());
        }}>恢复显示</button>
      </li>)}</ul>
    </details>}
    {model.recommendations.length > 0 && <section className="qr-week-next" aria-labelledby="qr-week-next-heading">
      <h2 id="qr-week-next-heading">下周工作方向</h2>
      <ul>{model.recommendations.map(item => <li key={item.kind + ':' + item.title}>
        <EvidenceButton rows={item.evidence} open={open} className="qr-week-next-tip" label={item.label + '：' + item.title + '，查看证据'}>
          <span className="qr-week-tip-label"><Icon name={directionIcons[item.kind]} size={17}/>{item.label}</span>
          <strong>{item.title}</strong><span>{item.reason}</span>
        </EvidenceButton>
      </li>)}</ul>
    </section>}
  </div>;
}
