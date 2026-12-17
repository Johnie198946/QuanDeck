import {Icon} from '../../src/components/ui/Icon';
import {InsightText, type OpenEvidence} from '../../src/components/homepage/ReportClaim';
import type {BriefState} from '../../src/components/homepage/useReportBrief';
import {type Claim} from '../../src/data/reportBrief';
import {deliveryReview, weeklyKind, type ReviewProject} from '../../src/data/reportReview';
import type {ReportFact, ReportPeriod} from '../../src/data/workReport';
import './review-highlights.css';

const headers = {
  delivery: {name: '交付', icon: 'check-circle', tone: 'jade'},
  overview: {name: '进展', icon: 'chart', tone: 'blue'},
  follow: {name: '跟进', icon: 'clock', tone: 'amber'},
} as const;

function AgentControl({agent, hasClaims}: {agent: BriefState; hasClaims: boolean}) {
  if (!agent.available) return hasClaims ? <small className="q-review-agent"><Icon name="ask-ai" size={16}/>Agent 概述</small>
    : <small>记录摘录</small>;
  return <div className="q-review-agent">
    <button type="button" onClick={agent.toggle} aria-pressed={agent.enabled} aria-label="Agent 概述"
      title={agent.enabled ? '关闭自动概述，查看原始分组' : '用默认 Agent 归纳本期记录'}>
      <Icon name="ask-ai" size={16}/><span aria-live="polite">{!agent.enabled ? '开启 Agent 概述' :
        agent.loading ? 'Agent 归纳中' : hasClaims ? 'Agent 概述' : '记录摘录'}</span>
    </button>
    {agent.enabled && !agent.loading && <button type="button" onClick={agent.refresh}
      aria-label={agent.failed ? '重试 Agent 概述' : '重新归纳'} title={agent.failed ? '概述暂不可用，重试' : '重新归纳'}>
      <Icon name="refresh" size={14}/>{agent.failed && '重试'}</button>}
  </div>;
}

export function ReportSummary({period, claims, hasShifts, summary, agent, open, rows}: {
  period: ReportPeriod; claims: Claim[]; hasShifts: boolean; summary: string; agent: BriefState; open: OpenEvidence; rows: ReportFact[];
}) {
  const personal = rows.filter(row => weeklyKind(row) === 'todoCompleted');
  const day = period === 'day', month = period === 'month';
  const keyPoints = month ? (['delivery', 'overview', 'follow'] as const).flatMap(kind => claims.filter(item => item.kind === kind).slice(0, 1))
    : claims.filter(item => item.kind === 'overview').slice(0, 4);
  const control = rows.length > 0 && <AgentControl agent={agent} hasClaims={!!claims.length || hasShifts}/>;
  if (day) return <div className="q-review-heading">
    <h3><Icon name="folder" size={17}/>{rows.some(row => row.project && row.task) ? '项目回顾' : '今日回顾'}</h3>
    {control}
  </div>;
  return <div className="q-review-summary">
    <div className="q-review-heading">
      <h3><Icon name={keyPoints.length && !summary ? 'ask-ai' : 'list-bullets'} size={18}/>{month ? '月报摘要' : '本周总结'}</h3>
      {personal.length > 0 && <button className="q-review-personal" type="button"
        onClick={event => open(personal, event.currentTarget)}>个人待办完成 {personal.length} 项</button>}
      {control}
    </div>
    {summary ? <p>{summary}</p> : keyPoints.map((claim, index) => {
      const label = headers[claim.kind as keyof typeof headers];
      return <button type="button" className="q-review-line" key={index} onClick={event => open(claim.rows, event.currentTarget, claim)}>
        {month && <small data-tone={label.tone}><Icon name={label.icon} size={13}/>{label.name}</small>}
        <span><InsightText claim={claim}/></span><Icon name="chevron-right" size={13}/>
      </button>;
    })}
  </div>;
}

function Metric({amount, label, rows, open}: {amount: number; label: string; rows: ReportFact[]; open: OpenEvidence}) {
  const body = <><b>{amount}</b> 项</>;
  return rows.length ? <button type="button" className="q-review-number" aria-label={label + ' ' + amount + ' 项，查看记录'}
    onClick={event => open(rows, event.currentTarget)}>{body}<Icon name="chevron-right" size={14}/></button>
    : <span className="q-review-number">{body}</span>;
}

export function ReportTotals({projects, rows, open}: {projects: ReviewProject[]; rows: ReportFact[]; open: OpenEvidence}) {
  const sorted = [...projects].sort((a, b) => b.tasks - a.tasks);
  const total = sorted.reduce((n, p) => n + p.tasks, 0);
  const buckets = sorted.slice(0, 2).map(project => ({name: project.name, count: project.tasks, rows: project.rows}));
  if (sorted.length > 2) buckets.push({name: sorted.length === 3 ? sorted[2].name : '其他',
    count: sorted.slice(2).reduce((n, project) => n + project.tasks, 0), rows: sorted.slice(2).flatMap(p => p.rows)});
  const {submitted, accepted, matched, outstanding} = deliveryReview(rows);
  if (!total && !submitted.length && !accepted.length) return null;
  const linked = [...matched, ...outstanding];
  return <div className="q-review-metrics">
    <section>
      <h4><Icon name="folder" size={15}/>项目任务<small>涉及 {projects.length} 个项目</small></h4>
      <Metric amount={total} label="项目任务" rows={buckets.flatMap(bucket => bucket.rows)} open={open}/>
      <div className="q-review-bars">
        {buckets.map((bucket, index) => <button key={index} style={{flex: bucket.count}} type="button"
          aria-label={bucket.name + ' ' + bucket.count + ' 项任务'} onClick={event => open(bucket.rows, event.currentTarget)}/>)}
      </div>
      <div className="q-review-legend">
        {buckets.map((bucket, index) => <button type="button" key={index} onClick={event => open(bucket.rows, event.currentTarget)}>
          <span>{bucket.name}</span><b>{bucket.count}</b></button>)}
      </div>
    </section>
    <section>
      <h4><Icon name="check-square" size={15}/>验收通过
        {submitted.length > 0 ? <button type="button" onClick={event => open(submitted, event.currentTarget)}>
          本月提交 {submitted.length} 项成果<Icon name="chevron-right" size={13}/></button> : <small>本月无提交记录</small>}
      </h4>
      <Metric amount={accepted.length} label="验收通过" rows={accepted} open={open}/>
      {linked.length > 0 && <>
        <div className="q-review-bars" aria-label="本月提交成果的验收情况">
          {linked.length <= 24 ? linked.map((row, index) => <button type="button" key={row.id}
            aria-label={row.title + (index < matched.length ? ' 已通过' : ' 待核对')} data-tone={index < matched.length ? 'jade' : 'amber'}
            title={row.title} onClick={event => open([row], event.currentTarget)}/>) :
            [matched, outstanding].map((part, index) => !!part.length && <button type="button" key={index} style={{flex: part.length}}
              data-tone={index ? 'amber' : 'jade'} aria-label={(index ? '待核对 ' : '已通过 ') + part.length} onClick={event => open(part, event.currentTarget)}/>)}
        </div>
        <div className="q-review-legend">
          {!!matched.length && <button data-tone="jade" type="button" onClick={event => open(matched, event.currentTarget)}>已通过 <b>{matched.length}</b></button>}
          {!!outstanding.length && <button data-tone="amber" type="button" onClick={event => open(outstanding, event.currentTarget)}>待核对 <b>{outstanding.length}</b></button>}
          {accepted.length > matched.length && <small>另有 {accepted.length - matched.length} 项非本期提交版本通过</small>}
        </div>
      </>}
    </section>
  </div>;
}
