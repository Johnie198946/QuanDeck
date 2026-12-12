import { useId, useMemo, useState } from 'react';
import type { ActivityModule, ActivityReview } from '../../data/activityReview';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import type { Snapshot } from '../../data/types';
import { reconcileRecapRows, workCategory, type WorkCategory } from '../../data/dailyRecap';
import { nextDate } from '../../data/timeline';
import { kindLabels, workReport } from '../../data/workReport';
import { desktopHost } from '../../integration/desktop';
import { Icon, type IconName } from '../ui/Icon';
import { activityModuleNames } from './ActivityReview';
import './daily-recap.css';

interface Props {
  today: string;
  review?: ActivityReview;
  failed?: boolean;
  ready: boolean;
  error: string;
  notes: KnowledgeNote[];
  projects: Snapshot[];
  onNote: (id: string, todo?: string) => void;
  onProject: (id: string) => void;
  onTask: (project: string, task: string, item?: string, output?: string) => void;
  onQuestion: (note: string, answer: string) => void;
}

type Source = { ref: string; module: ActivityModule; title: string; label: string; detail?: string; at?: string; open?: () => void };
type Item = { id: string; title: string; details: string[]; sources: Source[] };
const moduleIcons: Record<ActivityModule, IconName> = {
  home: 'calendar', notes: 'pencil', ideas: 'bulb', projects: 'check-square', search: 'search', monitor: 'chart',
};
const displayDate = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'UTC' });
const displayTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function openArchiveSource(ref: string, { notes, projects, onNote, onQuestion, onTask, onProject }: Props) {
  for (const note of notes) {
    if (ref === 'note:' + note.id || ref === 'canvas:' + note.id) return () => onNote(note.id);
    if (ref.startsWith('note-todo:' + note.id + ':')) return () => onNote(note.id, ref.slice(('note-todo:' + note.id + ':').length));
    if (ref.startsWith('note-answer:' + note.id + ':')) return () => onQuestion(note.id, ref.slice(('note-answer:' + note.id + ':').length));
    if (ref.startsWith('note-progress:' + note.id + ':') || ref.startsWith('project-chat:' + note.id + ':')) return () => onNote(note.id);
  }
  for (const { project, tasks, plans } of projects) {
    if (project.deletedAt) continue;
    if (ref === 'project:' + project.id) return () => onProject(project.id);
    const [kind] = ref.split(':');
    const prefix = kind + ':' + project.id + ':';
    if (!ref.startsWith(prefix)) continue;
    const tail = ref.slice(prefix.length);
    if (kind === 'task') {
      const task = Object.values(tasks).find(task => tail === task.id || tail.startsWith(task.id + ':'));
      if (task) return () => onTask(project.id, task.id);
    }
    if (kind === 'plan') {
      const plan = plans.find(plan => tail.startsWith(plan.id + ':'));
      if (plan?.taskId) return () => onTask(project.id, plan.taskId!);
    }
    if (['checkpoint', 'submission', 'review', 'plan'].includes(kind)) return () => onProject(project.id);
  }
}

function RecapItem({ item }: { item: Item }) {
  const modules = new Set(item.sources.map(source => source.module));
  const category = modules.size === 1 ? item.sources[0].module : undefined;
  return <article className="qh-recap-item">
    <details>
      <summary>
        <span className="qh-recap-glyph" data-module={category} aria-hidden="true">
          <Icon name={category ? moduleIcons[category] : 'link'} size={16}/>
        </span>
        <span className="qh-recap-title">{item.title}</span>
        <Icon name="chevron-down" size={14} className="qh-recap-chevron"/>
      </summary>
      <div className="qh-recap-story">
        {item.details.map((line, index) => <p key={index}>{line}</p>)}
        {!!item.sources.length && <ul aria-label="原始来源">{item.sources.map(source => <li key={source.ref}>
          <div><span>{source.label}</span>
            {source.at && Number.isFinite(Date.parse(source.at)) && <time dateTime={source.at}>{displayTime.format(new Date(source.at))}</time>}
            {source.open ? <button type="button" onClick={source.open}>{source.title}<Icon name="arrow-right" size={13}/></button> : <strong>{source.title}</strong>}
          </div>
          {source.detail && <p>{source.detail}</p>}
        </li>)}</ul>}
      </div>
    </details>
  </article>;
}

function RecapOverview({ items, unit }: { items: Item[]; unit: string }) {
  const [filter, setFilter] = useState<WorkCategory>();
  const restId = useId();
  const categories = { ...activityModuleNames, mixed: '跨模块', unknown: '未归类' };
  const sourceCount = new Set(items.flatMap(item => item.sources.map(source => source.ref))).size;
  const counts = new Map<WorkCategory, number>();
  for (const item of items) {
    const category = workCategory(item.sources);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const distribution = Array.from(counts).sort((a, b) => b[1] - a[1]);
  const active = filter && counts.has(filter) ? filter : undefined;
  const visible = active ? items.filter(item => workCategory(item.sources) === active) : items;
  return <div className="qh-recap-overview">
    <div className="qh-recap-figure">
      <div className="qh-recap-count"><strong>{items.length}</strong><span>{unit}</span></div>
      {items.length > 0 && <>
        <div className="qh-recap-chart-label">{unit === '项工作' ? '工作分布' : '记录分布'} {unit === '项工作' && <span>{sourceCount} 条原始记录</span>}</div>
        <div className="qh-recap-strip" aria-hidden="true">
          {distribution.map(([module, count]) => <i key={module} data-module={module} style={{flexGrow: count}}>
            {items.length <= 20 && Array.from({length: count}, (_, index) => <span key={index}/>)}
          </i>)}
        </div>
        <div className="qh-recap-legend" role="group" aria-label="按来源筛选工作">
          {distribution.map(([module, count]) => <button key={module} type="button" data-module={module}
            aria-pressed={active === module} onClick={() => setFilter(active === module ? undefined : module)}>
            <i aria-hidden="true"/>{categories[module]} <b>{count}</b>
          </button>)}
        </div>
      </>}
    </div>
    <div className="qh-recap-items" key={active ?? 'all'}>
      {active && <div className="qh-recap-filter"><span>{categories[active]} · {visible.length} {unit}</span>
        <button type="button" onClick={() => setFilter(undefined)}>显示全部</button></div>}
      {visible.slice(0, 3).map(item => <RecapItem item={item} key={item.id}/>)}
      {visible.length > 3 && <details className="qh-recap-rest"><summary aria-controls={restId}>
        其余 {visible.length - 3} {unit}<Icon name="chevron-down" size={13}/>
      </summary><div id={restId}>{visible.slice(3).map(item => <RecapItem item={item} key={item.id}/>)}</div></details>}
    </div>
  </div>;
}

export function DailyRecap(props: Props) {
  const { today, review, ready, error, failed, notes, projects, onNote, onProject, onTask } = props;
  const yesterday = nextDate(today, -1);
  const [selected, select] = useState<string>();
  const date = selected && selected < yesterday ? selected : yesterday;
  const choose = (day: string) => { if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day <= yesterday) select(day === yesterday ? undefined : day); };
  const archive = review?.days[date];
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const facts = useMemo(() => archive ? [] : workReport(projects, notes, undefined, date, date, zone), [archive, projects, notes, date, zone]);
  const rows = useMemo(() => archive ? reconcileRecapRows(archive.rows, projects) : [], [archive, projects]);
  const items: Item[] = archive ? rows.map(row => ({ ...row,
    sources: row.sources.map(source => ({ ...source, label: activityModuleNames[source.module], open: openArchiveSource(source.ref, props) })),
  })) : facts.map(fact => ({ id: fact.id, title: fact.title, details: [fact.detail || kindLabels[fact.kind]],
    sources: [{ ref: fact.id, module: fact.note ? 'notes' : 'projects', title: fact.title, label: [kindLabels[fact.kind], fact.projectName].filter(Boolean).join(' · '),
      open: fact.task && fact.project ? () => onTask(fact.project!, fact.task!, fact.item, fact.output)
        : fact.note ? () => onNote(fact.note!) : fact.project ? () => onProject(fact.project!) : undefined }],
  }));
  const native = !!desktopHost()?.readActivityReview;
  const trackedDate = !review?.start || date >= review.start;
  let status = '';
  if (failed) status = '暂时无法读取归档总结。';
  else if (!archive && native && trackedDate) status = review?.retryReason && review.retryDay === date
    ? review.retryReason : '正在等待当日归纳。';
  else if (!archive && !ready) status = '正在读取工作记录…';
  else if (!archive && error) status = '部分工作记录读取失败。';
  else if (!items.length) status = '这一天没有可核对的工作记录。';
  return <section className="qh-daily-recap" aria-label="每日总结">
    <header className="qh-recap-header">
      <div className="qh-recap-heading"><Icon name="list-bullets" size={19}/>
        <h2>{date === yesterday ? '昨日总结' : '每日总结'}</h2>
      </div>
      <nav aria-label="总结历史">
        {date < yesterday && <button type="button" className="qh-recap-return" onClick={() => choose(yesterday)}>回到昨天</button>}
        <button type="button" aria-label="前一天的总结" onClick={() => choose(nextDate(date, -1))}><Icon name="chevron-left" size={16}/></button>
        <label><span>{date.slice(0, 4) !== today.slice(0, 4) && date.slice(0, 4) + ' 年 '}{displayDate.format(new Date(date + 'T12:00:00Z')).replace(/(周.)$/, ' · $1')}</span>
          <input aria-label="总结日期" type="date" value={date} max={yesterday} onChange={event => choose(event.target.value)}/>
        </label>
        <button type="button" aria-label="后一天的总结" disabled={date === yesterday} onClick={() => choose(nextDate(date, 1))}><Icon name="chevron-right" size={16}/></button>
      </nav>
    </header>
    <div key={date} className="qh-recap-body">
      {status && <p role="status" className="qh-recap-status">{status}{items.length > 0 && ' 以下为现有工作记录。'}</p>}
      {items.length > 0 && <RecapOverview items={items} unit={archive ? '项工作' : '条记录'}/>}
    </div>
  </section>;
}
