import {useId, useState} from 'react';
import {dailyExcerpt} from '../../src/data/dailyWorkReport';
import {kindLabels, type ReportFact, type ReportPeriod} from '../../src/data/workReport';
import {factTime, nextCheck, shortEvent, weeklyKind, type ReviewProject} from '../../src/data/reportReview';
import {isPlace, type Claim} from '../../src/data/reportBrief';
import type {Shift} from '../../src/data/reportShifts';
import {Icon, type IconName} from '../../src/components/ui/Icon';
import {InsightText, japanTravel, PlaceCard, type OpenEvidence} from '../../src/components/homepage/ReportClaim';
import {ReportSummary, ReportTotals} from './ReviewHighlights';
import {WeekChanges} from './WeekChanges';
import type {BriefState} from '../../src/components/homepage/useReportBrief';
import corridor from '../../src/assets/receipt-scenes/gion-kifune-corridor.webp';
import marina from '../../src/assets/receipt-scenes/marina.webp';
import river from '../../src/assets/route-landmarks/arashiyama.webp';
import './project-review.css';

const location = {home: '首页', note: '帮你记', project: '项目管理', schedule: '日程', todo: '笔记待办', status: '任务状态', reply: '确认回复', agent: 'Agent 回复'};
type Props = {
  period: ReportPeriod; projects: ReviewProject[]; rows: ReportFact[]; open: OpenEvidence;
  claims: Claim[]; shifts: Shift<Claim>[]; agent: BriefState; summary: string; progressCount: number;
};
function projectArt(project: ReviewProject, claims: Claim[]) {
  const travel = claims.some(isPlace) || /行程|旅行|旅遊|旅游|游览|出游|之旅|度假|酒店/.test(project.name);
  const japanese = travel && japanTravel(project.name + claims.map(claim => claim.text).join(' '));
  const icon: IconName = travel ? 'map-pin' : /测试|实验|调试/.test(project.name) ? 'flask'
    : /设计|绘图|画面/.test(project.name) ? 'paintbrush' : /技术|硬件|服务器|部署/.test(project.name) ? 'box' : 'folder';
  return {icon, thumbnail: japanese ? river : undefined, cover: japanese ? corridor : travel && /迪拜|Dubai/i.test(project.name) ? marina : undefined};
}

function TaskList({project, open, id}: {project: ReviewProject; open: OpenEvidence; id: string}) {
  const [query, setQuery] = useState('');
  const search = query.trim().toLocaleLowerCase();
  const groups = [...project.groups].map(([key, group]) => {
    const tasks = [...group.tasks.values()].filter(task => !search ||
      [group.name, task.title, ...task.items.flatMap(row => [row.detail, ...(row.nextSteps ?? [])])].join('\n').toLocaleLowerCase().includes(search));
    return {key, name: group.name, tasks};
  }).filter(group => group.tasks.length);
  return <div className="q-review-library" id={id}>
    {project.tasks > 3 && <label><Icon name="search" size={16}/>
      <input type="search" value={query} onChange={event => setQuery(event.target.value)}
        aria-label={'搜索' + project.name + '的任务与记录'} placeholder="搜索任务与记录"/>
    </label>}
    {!groups.length && <p role="status">没有匹配的记录</p>}
    {groups.map(group => <section key={group.key} aria-label={group.name}>
      <h4>{group.name}<small>{group.tasks.length}</small></h4>
      {group.tasks.map(task => <div key={task.id}>
        <strong>{task.title}</strong>
        <ol>{task.items.map(point => <li key={point.id}>
          <button type="button" onClick={event => open([point], event.currentTarget)}>
            <time dateTime={point.at ?? point.date}>{point.date.slice(5).replace('-', '/')}</time>
            <span><span>{dailyExcerpt(point.detail, 155) || point.title}</span>
              {point.progressSource && point.nextSteps?.map((step, index) => <span key={index} className="q-project-review-next">下一步 · {step}</span>)}
            </span>
            <small>{point.progressSource ? location[point.progressSource] : kindLabels[point.kind]}</small>
            <Icon name="chevron-right" size={13}/>
          </button>
        </li>)}</ol>
      </div>)}
    </section>)}
  </div>;
}

function Milestones({project, claims, open}: {project: ReviewProject; claims: Claim[]; open: OpenEvidence}) {
  const nodes = claims.filter(claim => claim.kind === 'milestone').slice(0, 3)
    .map(claim => ({row: claim.rows[0], title: claim.title, claim: claim as Claim | undefined}));
  if (!nodes.length) {
    const days = new Set<string>();
    for (const row of project.rows) {
      if (days.has(row.date)) continue;
      days.add(row.date);
      nodes.push({row, title: dailyExcerpt(row.title, 22), claim: undefined});
      if (nodes.length === 3) break;
    }
  }
  return <div className="q-review-timeline">{nodes.sort((a, b) => factTime(a.row) - factTime(b.row)).map(({row, title, claim}, i) =>
    <button type="button" key={i} onClick={event => open(claim?.rows ?? [row], event.currentTarget, claim)}>
      <time dateTime={row.at || row.date}>{row.date.slice(5).replace('-', '/')}
        {row.at && nodes.some(other => other.row !== row && other.row.date === row.date)
          && ' ' + new Date(row.at).toLocaleTimeString('zh-CN', {hour: '2-digit', minute: '2-digit'})}</time>
      <span aria-hidden="true"/><strong>{title}</strong>
    </button>)}</div>;
}

function ProjectRow({project, period, open, claims, compact}: {
  project: ReviewProject; period: ReportPeriod; open: OpenEvidence; claims: Claim[]; compact: boolean;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const {icon, thumbnail, cover} = projectArt(project, claims);
  const headline = claims.find(item => item.kind === 'project');
  const checks = project.checks;
  const step = claims.find(item => item.kind === 'step' && (!checks.length ||
    item.rows.some(row => checks.some(check => row.task === check.task))));
  const plan = project.rows.find((row, index) => (row.nextSteps?.length || row.unresolved?.length) &&
    !project.rows.slice(0, index).some(newer => newer.task === row.task && ['accepted', 'done'].includes(newer.kind)));
  const action = checks[0] ?? plan;
  const actionText = step?.title || (action && nextCheck(action));
  const places = claims.filter(isPlace).filter((claim, index, list) => list.findIndex(other => other.kind === claim.kind) === index);
  const latest = project.rows.find(row => !['created', 'started'].includes(row.action || weeklyKind(row) || '')) ?? project.rows[0];
  const day = period === 'day', week = period === 'week';
  return <article className="q-review-entry" data-compact={compact}>
    <div className="q-review-row" data-cover={!!cover}>
      {day && cover && !compact && <img alt="" className="q-review-art" src={cover}/>}
      <details className="q-review-identity" onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary aria-controls={id} title={'查看' + project.name + '的任务与记录'}>
          {thumbnail && !day ? <img src={thumbnail} alt=""/> : <span className="q-review-symbol"><Icon name={icon} size={day ? 16 : 18}/></span>}
          <span><strong>{project.name}</strong><small>{project.tasks} 项任务 · {project.rows.length} 条记录</small></span>
          <Icon name="chevron-right" size={13}/>
        </summary>
      </details>
      {!compact && <>
        {week ? <Milestones project={project} claims={claims} open={open}/> :
          <button type="button" className="q-review-conclusion" onClick={event => open(headline?.rows || [latest], event.currentTarget, headline)}>
            <span>{headline ? day ? headline.title : <InsightText claim={headline}/> :
              shortEvent(latest) + ' · ' + dailyExcerpt(latest.taskTitle || latest.title, 48)}</span>
            {day && <Icon name="chevron-right" size={14}/>}
          </button>}
        <div className="q-review-actions">
          {actionText && <button type="button" className="q-review-action" data-tone={checks.length ? 'amber' : 'blue'}
            onClick={event => open(step?.rows || (checks.length ? checks : [action!]), event.currentTarget, step)}>
            <span><Icon name={checks.length ? 'clock' : 'arrow-right'} size={14}/>{week && (checks.length ? '需核对' : '建议')}</span>
            <strong>{actionText}</strong>{!day && <Icon name="chevron-right" size={13}/>}
          </button>}
          {day && headline && headline.text !== headline.title &&
            <button className="q-review-context" type="button" onClick={event => open(headline.rows, event.currentTarget, headline)}>
              <span><InsightText claim={headline}/></span><Icon name="chevron-right" size={12}/>
            </button>}
          {!actionText && !day && <button type="button" className="q-review-context"
            onClick={event => open([latest], event.currentTarget)}>查看最近记录 <Icon name="chevron-right" size={13}/></button>}
        </div>
      </>}
    </div>
    {expanded && <TaskList project={project} open={open} id={id}/>}
    {day && !compact && !!places.length && <div className="q-review-places">
      {places.map(claim => <PlaceCard key={claim.kind} claim={claim} open={open}/>)}
    </div>}
  </article>;
}

/** All interactive claims and counts are derived from this period's admitted evidence. */
export function ProjectReview({projects, period, rows, claims, shifts, agent, summary, open, progressCount}: Props) {
  const [all, showAll] = useState(false), [checks, showChecks] = useState(false);
  const day = period === 'day', week = period === 'week', month = period === 'month';
  const flagged = projects.filter(project => project.checks.length);
  const ordered = month ? [...projects].sort((a, b) => Number(!!b.checks.length) - Number(!!a.checks.length) || b.tasks - a.tasks) : projects;
  const filtered = checks && flagged.length ? flagged : ordered;
  const limit = month ? 4 : day ? 3 : 5;
  const mode = agent.available && !agent.enabled ? 'compact' : 'full';
  const visible = all || mode === 'compact' ? filtered : filtered.slice(0, limit);
  const count = projects.reduce((n, project) => n + project.tasks, 0);
  if (!projects.length && !rows.length && !summary) return null;
  return <section className="q-work-progress-review" aria-label="按项目回顾">
    <ReportSummary period={period} claims={claims} hasShifts={!!shifts.length} summary={summary} agent={agent} open={open} rows={rows}/>
    {month && rows.length > 0 && <ReportTotals projects={projects} rows={rows} open={open}/>}
    {projects.length > 0 && <>
      {!day && <div className="q-review-heading">
        <h3><Icon name={week ? 'chart' : 'list-bullets'} size={18}/>{week ? '项目推进' : '项目明细'}</h3>
        {week && <small>共 {count} 项任务，{progressCount} 项有进展</small>}
        {month && !!flagged.length && <button type="button" className="q-review-filter" aria-pressed={checks} onClick={() => {showChecks(!checks); showAll(false);}}>
          <Icon name="sliders" size={15}/>需核对 {flagged.length}</button>}
      </div>}
      <div className="q-review-list">
        {!day && mode === 'full' && <div className="q-review-columns"><span>项目</span><span>{week ? '本周关键节点' : '本月进展'}</span><span>下一步</span></div>}
        {visible.map(project => <ProjectRow key={project.id} period={period} project={project} open={open}
          claims={claims.filter(claim => claim.rows[0].project === project.id)} compact={mode === 'compact'}/>)}
        {filtered.length > limit && mode === 'full' &&
          <button type="button" className="q-review-expand" aria-expanded={all} onClick={() => showAll(!all)}>
            {all ? '收起项目' : '查看其余 ' + (filtered.length - limit) + ' 个项目'}<Icon name="chevron-down" size={14}/>
          </button>}
      </div>
    </>}
    {week && mode === 'full' && <>
      <WeekChanges projects={projects} claims={claims} shifts={shifts} open={open}/>
      {!!flagged.length && <section className="q-review-checks" aria-label="本周需要跟进">
        <h3><Icon name="clock" size={16}/>需要跟进</h3>
        {flagged.map(project => {
          const history = project.rows.filter(row => ['block', 'revision'].includes(row.kind) &&
            project.checks.some(check => row.task === check.task && row.delivery === check.delivery));
          const step = claims.find(item => item.kind === 'step' && item.rows.some(row => history.some(check =>
            row.project === check.project && row.task === check.task)));
          return <button key={project.id} type="button" onClick={event => open([...new Set([...history, ...(step?.rows ?? [])])], event.currentTarget, step)}>
            <strong>{project.name}</strong>
            <span>{shortEvent(history[0])} · {history[0].title}
              <small>{step ? <InsightText claim={step}/> : nextCheck(history[0])}</small>
            </span>
            <small>{history.length} 条记录</small><Icon name="chevron-right" size={14}/>
          </button>;
        })}
      </section>}
    </>}
  </section>;
}
