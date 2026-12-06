import { useEffect, useMemo, useRef, useState } from 'react';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import type { ActivityUsage, MonthlyActivityReport } from '../../data/activityReview';
import type { Snapshot } from '../../data/types';
import { nextDate } from '../../data/timeline';
import { kindLabels, reportRange, workReport, type ReportFact, type ReportPeriod } from '../../data/workReport';
import { useActivityReview } from './ActivityReview';
import { Icon, type IconName } from '../ui/Icon';
import './work-reports.css';

const periodNames = { day: '日报', week: '周报', month: '月报' };
const moduleNames = { home: '首页', notes: '帮你记', ideas: '帮你想', projects: '帮你管', search: '搜索', monitor: '帮你盯' };
const sections = [
  ['交付与验收', ['accepted', 'submission', 'done']],
  ['我的判断与要求', ['decision', 'request']],
  ['任务进展', ['progress']],
  ['执行问题与返工', ['block', 'revision']],
  ['笔记与画布', ['note', 'idea']],
] as const;
const sectionIcons: IconName[] = ['check-square', 'message', 'list-bullets', 'alert', 'pencil'];
const periods = Object.keys(periodNames) as ReportPeriod[];

function displayDate(start: string, end: string, period: ReportPeriod) {
  const format = (iso: string, options: Intl.DateTimeFormatOptions) =>
    new Date(iso + 'T12:00:00').toLocaleDateString('zh-CN', options);
  if (period === 'month') return format(start, { year: 'numeric', month: 'long' });
  if (period === 'week') return format(start, { year: 'numeric', month: 'short', day: 'numeric' }) +
    ' – ' + format(end, { ...(end.slice(0, 4) !== start.slice(0, 4) ? { year: 'numeric' } : {}), month: 'short', day: 'numeric' });
  return format(start, { year: 'numeric', month: 'short', day: 'numeric', weekday: 'long' });
}
const storeKey = 'quandeck.work-report-drafts.v1:';
type FinalReport = { at: string; summary: string; decisions: string; next: string; ids: string[] };
type Draft = { summary: string; decisions: string; next: string; finalizedAt?: string; factIds?: string[]; versions?: FinalReport[] };
const emptyDraft = { summary: '', decisions: '', next: '' };
function loadDraft(key: string): Draft {
  try { return { ...emptyDraft, ...JSON.parse(localStorage.getItem(storeKey + key) ?? '{}') }; }
  catch { return emptyDraft; }
}
function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[value]!);
}
function exportReport(title: string, range: string, draft: Draft, facts: ReportFact[], includeSources: boolean, charts: string) {
  const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' +
    escapeHtml(title) + '</title><style>body{color:#111111;margin:48px auto;padding:0 22px;max-width:780px;font:16px/1.7 system-ui}h2{border-top:1px solid #ddd;padding-top:16px}p{white-space:pre-wrap;overflow-wrap:anywhere}.qr-report-chart{margin:12px 0;border:1px solid #ddd;padding:10px 16px;border-radius:10px}.qr-report-bar{display:grid;grid-template-columns:1fr 2fr auto;gap:10px}.qr-report-bar meter{width:100%}.qr-report-distribution{display:flex;align-items:center;gap:16px}.qr-report-donut{display:grid;place-items:center;width:80px;height:80px;border-radius:50%;flex:none}.qr-report-donut::before{content:"";width:55px;height:55px;background:white;border-radius:50%}.qr-report-fish{width:100%;font-size:15px}@media print{article,.qr-report-chart{break-inside:avoid}.qr-report-donut{print-color-adjust:exact}}</style><h1>' +
    escapeHtml(title) + '</h1><p>' + escapeHtml(range) + '</p>' +
    ([['汇报摘要', draft.summary], ['我的判断', draft.decisions], ['下一步与待拍板', draft.next]] as const)
      .filter(([, value]) => value.trim()).map(([name, value]) => '<h2>' + name + '</h2><p>' + escapeHtml(value) + '</p>').join('') +
    sections.map(([name, kinds]) => {
      const rows = facts.filter(row => (kinds as readonly string[]).includes(row.kind) && (includeSources || ['submission','accepted','done'].includes(row.kind)));
      return rows.length ? '<h2>' + name + '</h2>' + rows.map(row => '<article><strong>' + escapeHtml(row.title) +
        '</strong><p>' + row.date + ' · ' + kindLabels[row.kind] + (row.version ? ' · v' + row.version : '') +
        (includeSources && row.detail ? '\n' + escapeHtml(row.detail) : '') + '</p></article>').join('') : '';
    }).join('') + (charts ? '<h2>数据图表</h2>' + charts : '') + '</html>';
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = title + '.html'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
interface Props {
  today: string; initialDate: string; projects: Snapshot[]; notes: KnowledgeNote[];
  onBack: () => void; onTask: (project: string, task: string, item?: string, output?: string) => void;
  onProject: (project: string) => void; onNote: (id: string) => void; onIdea: (id: string) => void;
}

export function WorkReports({ today, initialDate, projects, notes, onBack, onTask, onProject, onNote, onIdea }: Props) {
  const [period, selectPeriod] = useState<ReportPeriod>('day');
  const [date, selectDate] = useState(initialDate);
  const [evidence, showEvidence] = useState<ReportFact>();
  const tabs = useRef<HTMLDivElement>(null);
  const sourceButton = useRef<HTMLButtonElement | null>(null);
  const closeSource = useRef<HTMLButtonElement | null>(null);
  const archive = useActivityReview();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { start, end } = reportRange(date, period);
  const through = end > today ? today : end;
  const facts = useMemo(() => workReport(projects, notes, archive, start, through, zone), [projects, notes, archive, start, through, zone]);
  const range = start === end ? start : start + ' 至 ' + end;
  const key = period + ':' + start;
  useEffect(() => { tabs.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (evidence) closeSource.current?.focus(); }, [evidence]);
  function dismissSource() {
    showEvidence(undefined);
    requestAnimationFrame(() => sourceButton.current?.focus({ preventScroll: true }));
  }
  function changePeriod(next: ReportPeriod) {
    selectPeriod(next);
    showEvidence(undefined);
  }
  function shift(direction: number) {
    const target = direction < 0 ? nextDate(start, -1) : nextDate(end);
    if (target <= today) selectDate(target);
  }
  function openSource(row: ReportFact) {
    if (row.project && row.task) onTask(row.project, row.task, row.item, row.output);
    else if (row.project) onProject(row.project);
    else if (row.note) (row.kind === 'idea' ? onIdea : onNote)(row.note);
  }
  const usage = Object.entries(archive?.usage ?? {}).filter(([day]) => day >= start && day <= through);
  return <section className="qr-report" aria-label="工作汇报" onKeyDown={event => {
    if (event.key === 'Escape' && evidence) { event.stopPropagation(); dismissSource(); }
  }}>
    <div className="qr-report-layout" data-evidence={!!evidence}>
      <main className="qr-report-reading">
        <header className="qr-report-top"><button type="button" className="qr-report-back" aria-label="返回首页" onClick={onBack}><Icon name="chevron-left" size={18}/></button></header>
        <div className="qr-report-page">
          <h1>工作汇报</h1>
          <div className="qr-report-tabs" role="tablist" data-segment-motion="off" aria-label="报告周期" ref={tabs}>
            {periods.map((item, index) => <button key={item} id={'qr-tab-' + item} type="button"
              role="tab" aria-controls="qr-report-panel" aria-selected={item === period} tabIndex={item === period ? 0 : -1}
              onClick={() => changePeriod(item)} onKeyDown={event => {
                const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
                if (!step && event.key !== 'Home' && event.key !== 'End') return;
                event.preventDefault();
                const target = event.key === 'Home' ? 0 : event.key === 'End' ? periods.length - 1 : (index + step + periods.length) % periods.length;
                changePeriod(periods[target]);
                tabs.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[target]?.focus();
              }}>{periodNames[item]}</button>)}
          </div>
          <div className="qr-report-date">
            <button type="button" aria-label="上一期" onClick={() => { shift(-1); showEvidence(undefined); }}><Icon name="chevron-left" size={18}/></button>
            <label className="qr-report-date-picker"><span>{displayDate(start, end, period)}</span>
              <input type="date" aria-label="报告日期" value={date} max={today} onChange={event => {
                if (event.target.value && event.target.value <= today) { selectDate(event.target.value); showEvidence(undefined); }
              }}/>
            </label>
            <button type="button" aria-label="下一期" disabled={end >= today} onClick={() => { shift(1); showEvidence(undefined); }}><Icon name="chevron-right" size={18}/></button>
          </div>
          <ReportBody key={key} storageId={key} period={period} title={periodNames[period]} range={range} facts={facts} usage={usage} monthly={period === 'month' ? archive?.reports[start.slice(0, 7)] : undefined} open={(row, button) => {
            sourceButton.current = button; showEvidence(row);
          }}/>
        </div>
      </main>
      {evidence && <aside className="qr-report-source" aria-label="证据详情">
        <header><button data-qd-dismiss className="qr-report-back" ref={closeSource} type="button" aria-label="关闭证据" onClick={dismissSource}><Icon name="close" size={18}/></button><span>证据详情</span></header>
        <div className="qr-report-source-content">
          <h2>{evidence.title}</h2>
          <p className="qr-report-tags">{[kindLabels[evidence.kind], evidence.date, evidence.projectName, evidence.version && 'v' + evidence.version].filter(Boolean).map((item, index) => <span key={index}>{item}</span>)}</p>
          <p className="qr-report-copy">{evidence.detail || '这条记录没有正文。'}</p>
          {evidence.goal && <details><summary>任务目标与背景</summary><p className="qr-report-copy">{evidence.goal}</p></details>}
          {(evidence.project || evidence.note) && <button className="qr-report-source-link" type="button" onClick={() => openSource(evidence)}>打开来源 <Icon name="external" size={15}/></button>}
        </div>
      </aside>}
    </div>
  </section>;
}

function ReportBody({ storageId, period, title, range, facts, usage, monthly, open }: {
  storageId: string; period: ReportPeriod; title: string; range: string; facts: ReportFact[];
  usage: [string, ActivityUsage[string]][];
  monthly?: MonthlyActivityReport;
  open: (row: ReportFact, button: HTMLButtonElement) => void;
}) {
  const [draft, setDraft] = useState(() => loadDraft(storageId));
  const [editing, edit] = useState(false);
  const [share, setShare] = useState(false);
  const [error, setError] = useState('');
  const chartSection = useRef<HTMLElement>(null);
  const rowIndex = new Map(facts.map(row => [row.id, row]));
  const rows = draft.finalizedAt && draft.factIds
    ? draft.factIds.flatMap(id => rowIndex.get(id) ?? [])
    : facts;
  const missing = draft.finalizedAt && (draft.factIds?.length ?? 0) > rows.length;
  const unique = (input: ReportFact[]) => new Set(input.filter(row => row.task).map(row => row.project + ':' + row.task)).size;
  const accepted = rows.filter(row => row.kind === 'accepted');
  const submitted = rows.filter(row => row.kind === 'submission');
  const acceptedDeliveries = new Set(accepted.map(row => row.project + ':' + row.delivery)).size;
  const submittedDeliveries = new Set(submitted.map(row => row.project + ':' + row.delivery)).size;
  const advanced = unique(rows.filter(row => ['progress', 'submission', 'accepted', 'revision', 'done'].includes(row.kind)));
  const keys = new Map<string, { name: string; facts: ReportFact[] }>();
  for (const row of rows) if (row.task && row.project) {
    const key = row.project + ':' + row.task;
    const entry = keys.get(key) ?? { name: row.projectName || '项目', facts: [] };
    entry.facts.push(row); keys.set(key, entry);
  }
  const activityByProject = new Map<string, { name: string; total: number }>();
  for (const entry of keys.values()) if (entry.facts.some(row => ['progress', 'submission', 'accepted', 'revision', 'done'].includes(row.kind))) {
    const id = entry.facts[0].project!;
    const count = activityByProject.get(id) ?? { name: entry.name, total: 0 };
    activityByProject.set(id, { ...count, total: count.total + 1 });
  }
  const automaticSummary = rows.length
    ? '本期 ' + advanced + ' 项项目任务有推进记录，提交 ' + submittedDeliveries + ' 项独立成果，' + acceptedDeliveries + ' 项成果有验收通过记录。' +
      (accepted.length ? '\n已验收：' + [...new Set(accepted.map(row => row.title))].slice(0, 3).join('、') + '。' : '')
    : '本期没有可汇报的工作记录。';
  const summary = (draft.finalizedAt && draft.versions?.at(-1)?.summary) || draft.summary || automaticSummary;
  const returning = unique(rows.filter(row => row.kind === 'revision'));
  const blocked = unique(rows.filter(row => row.kind === 'block'));
  const totals = Object.entries(moduleNames).map(([module, label]) => {
    const slices = usage.map(([, values]) => values[module as keyof typeof values]);
    return { module, label, clicks: slices.reduce((sum, data) => sum + (data?.clicks ?? 0), 0),
      seconds: slices.reduce((sum, data) => sum + (data?.seconds ?? 0), 0),
      controls: slices.reduce<Record<string,number>>((acc, value) => {
        for (const [key, total] of Object.entries(value?.controls ?? {})) acc[key] = (acc[key] ?? 0) + total;
        return acc;
      }, {}) };
  }).filter(value => value.clicks || value.seconds);
  const priority: Partial<Record<ReportFact['kind'], number>> = { block: 5, revision: 4, accepted: 3, submission: 2 };
  const prominent = [...keys.values()].sort((a, b) => {
    const weight = (group: typeof a) => Math.max(...group.facts.map(row => (priority[row.kind] ?? 1)));
    return weight(b) - weight(a);
  }).slice(0, 3);
  const controlLabel: Record<string,string> = { edit:'编辑', add:'新建', remove:'删除', submit:'提交', open:'打开详情', picture:'插入图片',
    attachment:'附件', schedule:'日程', chat:'发消息', run:'开始执行', report:'工作汇报', accept:'确认验收', revision:'发送修改意见', brief:'保存任务要求', other:'其他控件' };
  function save(value: Draft) {
    try { localStorage.setItem(storeKey + storageId, JSON.stringify(value)); setDraft(value); setError(''); return true; }
    catch { setError('保存暂未完成，请重试。'); return false; }
  }
  const groups = sections.map(([heading, kinds], index) => ({
    heading, icon: sectionIcons[index], id: 'qr-section-' + index,
    items: rows.filter(row => (kinds as readonly string[]).includes(row.kind)),
  }));
  return <>
      <div className="qr-report-actions">
        {draft.finalizedAt ? <button className="qr-report-primary" type="button" onClick={() => { if (save({ ...draft, finalizedAt: undefined, factIds: undefined })) edit(true); }}><Icon name="pencil" size={16}/>继续修订</button>
          : <><button type="button" className="qr-report-primary" aria-expanded={editing} onClick={() => edit(!editing)}><Icon name="pencil" size={16}/>{editing ? '退出编辑' : '编辑汇报'}</button>
            <button type="button" disabled={!rows.length && !draft.summary.trim()} onClick={() => {
              const at = new Date().toISOString();
              const ids = rows.map(row => row.id);
              if (save({ ...draft, finalizedAt: at, factIds: ids, versions: [...(draft.versions ?? []),
                { at, summary, decisions: draft.decisions, next: draft.next, ids }].slice(-20) })) edit(false);
            }}>定稿</button></>}
        <button type="button" aria-expanded={share} onClick={() => setShare(!share)}><Icon name="external" size={15}/>导出 HTML</button>
      </div>
    <article role="tabpanel" aria-labelledby={'qr-tab-' + period} id="qr-report-panel" className="qr-report-panel">
    {error && <p role="alert">{error}</p>}
    {share && <div className="qr-report-export"><label><input type="checkbox" form="report-export" name="sources"/> 包含证据摘录</label>
      <form id="report-export" onSubmit={event => {
        event.preventDefault();
        const charts = [...(chartSection.current?.querySelectorAll('.qr-report-chart') ?? [])]
          .map(chart => chart.outerHTML).join('');
        exportReport(title + ' ' + range, range, { ...draft, summary }, rows, new FormData(event.currentTarget).has('sources'), charts);
        setShare(false);
      }}>
        <button type="submit">下载报告</button>
      </form>
    </div>}
    {editing && !draft.finalizedAt && <form className="qr-report-editor" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      if (save({ ...draft, summary: String(data.get('summary')), decisions: String(data.get('decisions')), next: String(data.get('next')) })) edit(false);
    }}>
      <label>汇报摘要<textarea name="summary" defaultValue={draft.summary || automaticSummary} rows={4}/></label>
      <label>我的判断<textarea name="decisions" defaultValue={draft.decisions} rows={3}/></label>
      <label>下一步与待拍板<textarea name="next" defaultValue={draft.next} rows={3}/></label>
      <button className="qr-report-primary" type="submit">保存草稿</button>
    </form>}
    <div className="qr-report-columns">
    <div className="qr-report-story">
    <section className="qr-report-section qr-report-summary">
      <h2>{title}摘要</h2>
      <p className="qr-report-tags"><span><Icon name="calendar" size={14}/>{range}</span><span>{draft.finalizedAt ? '已定稿' : '草稿'}</span></p>
      <p className="qr-report-copy">{summary}</p>
      {missing && <p className="qr-report-muted">部分定稿来源已不可用，证据列表只展示现存记录。</p>}
      {!!draft.versions?.length && <details><summary>定稿记录 · {draft.versions.length} 版</summary>
        {[...draft.versions].reverse().map(version => <details key={version.at}>
          <summary>{new Date(version.at).toLocaleString('zh-CN')} · {version.ids.length} 条来源</summary>
          <p className="qr-report-copy">{version.summary}</p>
          {version.decisions && <p className="qr-report-copy">{version.decisions}</p>}
          {version.next && <p className="qr-report-copy">{version.next}</p>}
        </details>)}
      </details>}
      {draft.decisions && <><h4>我的判断</h4><p className="qr-report-copy">{draft.decisions}</p></>}
      {draft.next && <><h4>下一步与待拍板</h4><p className="qr-report-copy">{draft.next}</p></>}
    </section>
    {prominent.length > 0 && <section className="qr-report-section"><h3>重点关注 <small>{prominent.length}</small></h3>
      {prominent.map(entry => {
        const row = entry.facts.find(item => item.kind === 'block' || item.kind === 'revision') ??
          entry.facts.find(item => item.kind === 'accepted' || item.kind === 'submission') ?? entry.facts[0];
        return <button className="qr-report-fact" key={row.project + ':' + row.task} type="button" onClick={event => open(row, event.currentTarget)}>
          <span><strong>{row.title}</strong><small>{entry.name} · {kindLabels[row.kind]} · {entry.facts.length} 条记录</small></span><Icon name="chevron-right" size={15}/>
        </button>;
      })}</section>}
    {groups.map(({ heading, id, items: group }) => group.length > 0 &&
      <section className="qr-report-section" key={id} id={id} tabIndex={-1}><h3>{heading} <small>{group.length}</small></h3>
        {group.map(row => <button type="button" key={row.id} className="qr-report-fact" onClick={event => open(row, event.currentTarget)}>
          <span><strong>{row.title}</strong>
            <small>{[row.date, row.projectName, kindLabels[row.kind], row.version && 'v' + row.version].filter(Boolean).join(' · ')}</small></span>
          <Icon name="chevron-right" size={15}/>
        </button>)}
      </section>)}
    </div>
    <div className="qr-report-rail">
      <nav className="qr-report-directory" aria-label="汇报目录">
        {groups.map(({ id, heading, icon, items }) => <button type="button" key={id} disabled={!items.length}
          onClick={() => document.getElementById(id)?.focus()}><Icon name={icon} size={20}/><span>{heading}</span><small>{items.length}</small></button>)}
        <button type="button" onClick={() => chartSection.current?.focus()}><Icon name="chart" size={20}/><span>数据与使用</span><Icon name="chevron-right" size={16}/></button>
      </nav>
    <section ref={chartSection} tabIndex={-1} className="qr-report-section qr-report-data"><h3>数据与使用</h3>
      {advanced > 0 && <div className="qr-report-chart">
        <h4>按项目统计有推进记录的任务</h4>
        {[...activityByProject].sort((a, b) => b[1].total - a[1].total).map(([id, { name, total }]) => <div key={id} className="qr-report-bar">
          <span>{name}</span><meter min={0} max={advanced} value={total} aria-label={name + '有进展任务'}/><b>{total} 项</b>
        </div>)}
      </div>}
      {keys.size > 0 && <div className="qr-report-chart"><h4>本期任务记录分布</h4>
        <div className="qr-report-distribution">
          <div className="qr-report-donut" role="img" aria-label={advanced + ' 项有推进，' + (keys.size - advanced) + ' 项有其他记录'}
            style={{ background: 'conic-gradient(#222222 0 ' + advanced / keys.size * 100 + '%, #ededed 0 100%)' }}/>
          <p>有推进 {advanced} / {keys.size} 项<br/>仅其他记录 {keys.size - advanced} / {keys.size} 项</p>
        </div>
      </div>}
      {(blocked > 0 || returning > 0) && <div className="qr-report-chart"><h4>问题排查</h4>
        <p className="qr-report-muted">下图列出排查入口。具体原因及影响以执行记录和验收意见为准。</p>
        <svg className="qr-report-fish" viewBox="0 0 600 112" role="img" aria-label="问题排查鱼骨图">
          <path d="M38 59H489l-10 -6m10 6l-10 6" fill="none" stroke="currentColor"/>
          {blocked > 0 && <><path d="M104 28l42 31" stroke="currentColor"/><text x="92" y="20">执行受阻 {blocked} 项</text></>}
          {returning > 0 && <><path d="M272 93l42 -34" stroke="currentColor"/><text x="254" y="107">成果返工 {returning} 项</text></>}
          <text x="496" y="64">待核原因</text>
        </svg>
      </div>}
      <h4>产品功能使用</h4>
      {totals.length ? <><p className="qr-report-muted">本期有 {usage.length} 天记录了界面使用。下表按前台活跃与点击统计。</p>
        <ul className="qr-report-usage">{totals.map(value => <li key={value.module}><strong>{value.label}</strong><div>
          <span>{Math.floor(value.seconds / 60)} 分 {value.seconds % 60} 秒 · {value.clicks} 次点击</span>
          <small>{Object.entries(value.controls).sort((a,b) => b[1] - a[1]).slice(0,5).map(([key, count]) => {
            const [type, action] = key.split('.');
            return (type === 'nav' ? '前往' + (moduleNames[action as keyof typeof moduleNames] ?? action) : controlLabel[action] ?? action) + ' ' + count + ' 次';
          }).join(' · ')}</small>
        </div></li>)}</ul></> : <p className="qr-report-muted">该周期没有可用的界面使用统计。</p>}
    </section>
    {monthly?.work && <section className="qr-report-section">
      <h3>归档复盘</h3>
      <p className="qr-report-muted">来自月末归档的辅助分析 · {monthly.trackedDays} 天</p>
      {([['工作概况', monthly.work], ['做得好的地方', monthly.strengths], ['改进空间', monthly.gaps], ['下月行动建议', monthly.next]] as const)
        .filter(([, value]) => value).map(([name, value]) => <div key={name}><h4>{name}</h4><p className="qr-report-copy">{value}</p></div>)}
    </section>}
    </div>
    </div>
    </article>
  </>;
}
