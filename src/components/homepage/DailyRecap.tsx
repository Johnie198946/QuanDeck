import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LoadingState } from '../ui/LoadingState';
import type { ActivityModule, ActivityReview, DailyBrief, DailyParagraph, DailyTopic } from '../../data/activityReview';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import type { Snapshot } from '../../data/types';
import { reconcileRecapRows, workCategory, type WorkCategory } from '../../data/dailyRecap';
import { nextDate } from '../../data/timeline';
import { reportFactLabel, workReport } from '../../data/workReport';
import { desktopHost } from '../../integration/desktop';
import { Icon, type IconName } from '../ui/Icon';
import { activityModuleNames } from './ActivityReview';
import '../knowledge/note-answer.css';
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

function openArchiveSource(ref: string, { notes, projects, onNote, onQuestion, onTask, onProject }: Props, owner?: string) {
  if (owner && (ref.startsWith('note-record:') || ref.startsWith('project-chat:') || ref.startsWith('note:project-analysis-')) &&
      projects.some(({ project }) => project.id === owner && !project.deletedAt)) return () => onProject(owner);
  for (const note of notes) {
    if (ref === 'note:' + note.id || ref === 'canvas:' + note.id || ref.startsWith('note:' + note.id + ':edit:') ||
        ref.startsWith('note-record:' + note.id + ':')) return () => onNote(note.id);
    if (ref.startsWith('note-outcome:' + note.id + ':')) return () => onNote(note.id, ref.slice(('note-outcome:' + note.id + ':').length));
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
    if (['checkpoint', 'submission', 'review', 'plan', 'project'].includes(kind)) return () => onProject(project.id);
  }
}

const tones = { work: 'blue', result: 'jade', pending: 'amber' };

function Highlight({ text, phrase, kind }: { text: string; phrase?: string; kind: DailyTopic['kind'] }) {
  if (!phrase || !text.includes(phrase)) return text;
  const start = text.indexOf(phrase);
  return <>{text.slice(0, start)}<strong data-answer-highlight={tones[kind]}>{phrase}</strong>{text.slice(start + phrase.length)}</>;
}

function BriefParagraph({ brief }: { brief: DailyParagraph }) {
  return <p className="qh-recap-prose qd-answer-content" aria-label="工作概述">
    {(['work', 'result', 'pending'] as const).map(field =>
      <Highlight key={field} text={brief[field]} phrase={brief.highlights?.[field]} kind={field}/>
    )}
  </p>;
}

function RecapItem({ item, expanded }: { item: Item; expanded?: boolean }) {
  const modules = new Set(item.sources.map(source => source.module));
  const category = modules.size === 1 ? item.sources[0].module : undefined;
  return <article className="qh-recap-item">
    <details open={expanded}>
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

function RecapOverview({ items, unit, brief, status }: { items: Item[]; unit: string; brief?: DailyBrief; status: string }) {
  type Filter = WorkCategory | 'all' | { item: string } | { topic: number };
  const topics = brief && 'topics' in brief ? brief.topics : undefined;
  const [expandedTopics, setExpandedTopics] = useState(false);
  const topicButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const back = useRef<HTMLButtonElement>(null);
  const restore = useRef<number | undefined>(undefined);
  const [filter, setFilter] = useState<Filter>();
  const trigger = useRef<HTMLButtonElement | null>(null);
  const all = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const restId = useId();
  const categories = { ...activityModuleNames, mixed: '跨模块', unknown: '未归类' };
  const sourceCount = new Set(items.flatMap(item => item.sources.map(source => source.ref))).size;
  const groups = new Map<WorkCategory, Item[]>();
  for (const item of items) {
    const category = workCategory(item.sources);
    const group = groups.get(category);
    if (group) group.push(item);
    else groups.set(category, [item]);
  }
  const distribution = Array.from(groups).sort((a, b) => b[1].length - a[1].length);
  const single = typeof filter === 'object' && 'item' in filter ? items.find(item => item.id === filter.item) : undefined;
  const topic = typeof filter === 'object' && 'topic' in filter ? topics?.[filter.topic] : undefined;
  const active = typeof filter === 'string' && (filter === 'all' || groups.has(filter)) ? filter : undefined;
  const visible = topic ? items.filter(item => topic.rowIds.includes(item.id))
    : single ? [single] : active && active !== 'all' ? groups.get(active)! : items;
  const showing = !!(topic || single || active);
  useLayoutEffect(() => {
    if (topic) back.current?.focus({ preventScroll: true });
    if (!showing && restore.current !== undefined) {
      (topicButtons.current[restore.current] ?? all.current)?.focus({ preventScroll: true });
      restore.current = undefined;
    }
  }, [topic, showing]);
  function toggle(key: Filter, button: HTMLButtonElement) {
    trigger.current = button;
    const same = typeof key === 'string' ? active === key : 'item' in key && single?.id === key.item;
    setFilter(same ? undefined : key);
  }
  function close() {
    setFilter(undefined);
    if (typeof filter === 'object' && 'topic' in filter) {
      restore.current = filter.topic;
      return;
    }
    (trigger.current?.isConnected ? trigger.current : all.current)?.focus({preventScroll: true});
  }
  const total = {
    'aria-pressed': active === 'all', 'aria-controls': panelId,
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => toggle('all', event.currentTarget),
  };
  return <div className="qh-recap-overview" onKeyDown={event => {
    if (event.key === 'Escape' && showing) { event.stopPropagation(); close(); }
  }}>
    <div className="qh-recap-figure">
      <button ref={all} type="button" className="qh-recap-count" data-many={items.length >= 100 || undefined} {...total}>
        <strong>{items.length}</strong><span>{unit}</span><Icon name="chevron-right" size={15}/>
      </button>
      <button type="button" className="qh-recap-chart-label" {...total}>
        {unit === '项工作' ? '工作分布' : '记录分布'}{unit === '项工作' && <span>{sourceCount} 条原始记录</span>}
      </button>
      <div className="qh-recap-strip" role="group" aria-label="工作分布色块">
        {distribution.map(([module, group]) => items.length <= 8
          ? group.map(item => <button type="button" key={item.id} data-module={module}
            aria-label={categories[module] + ' · ' + item.title} title={item.title} aria-controls={panelId}
            aria-pressed={single?.id === item.id} onClick={event => toggle({item: item.id}, event.currentTarget)}/>)
          : <button type="button" key={module} data-module={module} style={{flexGrow: group.length}}
            aria-label={categories[module] + ' ' + group.length + ' ' + unit} aria-controls={panelId}
            aria-pressed={active === module} onClick={event => toggle(module, event.currentTarget)}/>)}
      </div>
      <div className="qh-recap-legend" role="group" aria-label="按来源筛选工作">
        {distribution.map(([module, group]) => <button key={module} type="button" data-module={module}
          aria-controls={panelId} aria-pressed={active === module} onClick={event => toggle(module, event.currentTarget)}>
          <i aria-hidden="true"/>{categories[module]} <b>{group.length}</b>
        </button>)}
      </div>
    </div>
    <div id={panelId} className="qh-recap-reading">
      {!showing ? topics
        ? <div className="qh-recap-topics" role="group" aria-label="按主题阅读工作概述">
          {topics.slice(0, expandedTopics ? undefined : 4).map((section, index) =>
            <button type="button" className="qh-recap-topic" key={section.rowIds.join('|')}
              ref={node => { topicButtons.current[index] = node; }}
              onClick={event => toggle({topic: index}, event.currentTarget)}>
              <span className="qd-answer-content"><b>{section.title}</b>
                <Highlight text={section.summary} phrase={section.highlight} kind={section.kind}/>
              </span>
              <Icon name="chevron-right" size={14}/>
            </button>
          )}
          {topics.length > 4 && <button type="button" className="qh-recap-more" aria-expanded={expandedTopics}
            onClick={() => setExpandedTopics(!expandedTopics)}>
            {expandedTopics ? '收起更多主题' : '再看 ' + (topics.length - 4) + ' 个主题'}<Icon name="chevron-down" size={14}/>
          </button>}
        </div>
        : brief && !('topics' in brief) ? <BriefParagraph brief={brief}/>
        : <div className="qh-recap-placeholder">
          <p role="status" className="qh-recap-status">{status || '这天仅保存了工作明细。'}</p>
          <button type="button" onClick={() => setFilter('all')}>查看明细<Icon name="chevron-right" size={14}/></button>
        </div>
        : <>
          <div className="qh-recap-filter">
            <span role="status">{topic ? topic.title : single ? '工作详情' : active && active !== 'all' ? categories[active] : '全部'} · {visible.length} {unit}</span>
            {active !== 'all' && <button type="button" onClick={() => { setFilter('all'); all.current?.focus({preventScroll:true}); }}>显示全部</button>}
            <button ref={back} type="button" onClick={close}>{brief ? '返回概述' : '收起明细'}</button>
          </div>
          <div className="qh-recap-items" key={topic?.rowIds.join('|') ?? single?.id ?? active}>
            {visible.slice(0, 3).map(item => <RecapItem item={item} expanded={!!single || (!!topic && visible.length === 1)} key={item.id}/>)}
            {visible.length > 3 && <details className="qh-recap-rest"><summary aria-controls={restId}>
              其余 {visible.length - 3} {unit}<Icon name="chevron-down" size={13}/>
            </summary><div id={restId}>{visible.slice(3).map(item => <RecapItem item={item} key={item.id}/>)}</div></details>}
          </div>
        </>}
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
  // Topic links refer to the reconciled archive. Later task changes must not
  // regroup those IDs and orphan the links in an existing daily summary.
  const rows = useMemo(() => !archive ? [] : archive.brief && 'topics' in archive.brief
    ? archive.rows : reconcileRecapRows(archive.rows, projects), [archive, projects]);
  const items: Item[] = archive ? rows.map(row => ({ ...row,
    sources: row.sources.map(source => ({ ...source, label: [activityModuleNames[source.module], source.projectName].filter(Boolean).join(' · '), open: openArchiveSource(source.ref, props, source.projectId) })),
  })) : facts.map(fact => ({ id: fact.id, title: fact.title, details: [fact.detail || reportFactLabel(fact)],
    sources: [{ ref: fact.id, module: fact.note ? 'notes' : 'projects', title: fact.title, label: [reportFactLabel(fact), fact.projectName].filter(Boolean).join(' · '),
      open: fact.task && fact.project ? () => onTask(fact.project!, fact.task!, fact.item, fact.output)
        : fact.note ? () => onNote(fact.note!) : fact.project ? () => onProject(fact.project!) : undefined }],
  }));
  const native = !!desktopHost()?.readActivityReview;
  const trackedDate = !review?.start || date >= review.start;
  let status = '', reading = false;
  if (failed) status = '暂时无法读取归档总结。';
  else if ((!archive || archive.briefPending) && native && trackedDate) status = review?.retryReason && review.retryDay === date
    ? review.retryReason : archive?.briefPending ? '正在整理这一天的进展和结论…' : '正在等待当日归纳。';
  else if (!archive && error) status = '部分工作记录读取失败。';
  else if (!archive && !ready) { reading = true; status = '正在读取工作记录'; }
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
      {items.length > 0
        ? <RecapOverview items={items} unit={archive ? '项工作' : '条记录'} brief={archive?.brief} status={status}/>
        : reading ? <LoadingState>{status}</LoadingState> : <p role="status" className="qh-recap-status">{status}</p>}
    </div>
  </section>;
}
