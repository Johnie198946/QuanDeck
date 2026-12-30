import {reportNoteBodyAt} from '../../data/weeklyNoteChanges';
import {TemporaryButton,useConversationEntry} from '../chat/ConversationAccess';
import {reportReference} from '../../data/projections/temporaryReport';
import {ReportRecords,recordTime,recordLabel} from './ReportRecords';
import {type ReadNote,recordExcerpt,recordSummary,recordText,relatedRecords,writtenUpdate} from '../../data/reportRecords';
import {reportCover} from './reportCover';
import {reportOverview} from '../../data/reportOverview';
import {ReportLandscape} from './ReportLandscape';
import { ModalDialog } from '../ui/ModalDialog';
import { localValues } from '../../integration/protectedStorage';
import {factStamp, freezeEvidence, reportEdition, sameReportSource} from '../../data/reportChanges';
import {ProjectReview} from '../../../ui/workbench/ProjectReview';
import {bindReview, briefScope, isPlace, summarizeDay, type Brief, type Claim} from '../../data/reportBrief';
import {deliveryReview, reviewProjects, showsProgress, taskCount, visibleReportRows} from '../../data/reportReview';
import {ClaimDetail, type OpenEvidence} from './ReportClaim';
import {NoteExcerpt} from '../knowledge/NoteExcerpt';
import {useReportBrief} from './useReportBrief';
import {saveProjectDocument} from '../../integration/projectDocuments';
import {dailyNextSteps, reviewHtml} from './reviewExport';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import type { ActivityModule, ActivityUsage, MonthlyActivityReport } from '../../data/activityReview';
import {ActivityRibbon} from './ActivityRibbon';
import type { Snapshot } from '../../data/types';
import { nextDate } from '../../data/timeline';
import { weeklyFactLabels, weeklyWorkFacts, weeklyWorkReport, type WeeklyCard, type WeeklyFact } from '../../data/weeklyWorkReport';
import { reportFactLabel, reportDraftPrefix as storeKey, reportRange, workReport, type ReportFact, type ReportPeriod } from '../../data/workReport';
import { useActivityReview } from './ActivityReview';
import { WeeklyReportView, type WeeklyFeedback } from './WeeklyReport';
import { weeklyReportHtml } from './weeklyReportExport';
import { Icon, type IconName } from '../ui/Icon';
import { dailyExcerpt, dailyLabel, dailyReportText, dailyWorkReport } from '../../data/dailyWorkReport';
import './work-reports.css';
import { CopyDailyReport, DailyChecklist, DailyReportView, dailyReportHtml } from './DailyReport';

const periodNames = { day: '日报', week: '周报', month: '月报' };
const moduleNames = { home: '首页', notes: '帮你记', ideas: '帮你想', projects: '项目管理', search: '搜索', monitor: '帮你盯' };
const sections = [
  ['交付与验收', ['accepted', 'submission', 'done']],
  ['我的判断与要求', ['decision', 'request']],
  ['任务进展', ['progress']],
  ['执行问题与返工', ['block', 'revision']],
  ['笔记与画布', ['note', 'idea']],
  ['日程安排', ['schedule']],
  ['结束与废止', []],
] as const;
const sectionIcons: IconName[] = ['check-square', 'message', 'list-bullets', 'alert', 'pencil', 'calendar', 'pause'];
function belongsToSection(row: ReportFact, kinds: readonly string[]) {
  return row.manual || row.discarded ? !kinds.length : kinds.includes(row.kind);
}
const periods = Object.keys(periodNames) as ReportPeriod[];

function displayDate(start: string, end: string, period: ReportPeriod) {
  const format = (iso: string, options: Intl.DateTimeFormatOptions) =>
    new Date(iso + 'T12:00:00').toLocaleDateString('zh-CN', options);
  if (period === 'month') return format(start, { year: 'numeric', month: 'long' });
  if (period === 'week') return format(start, { year: 'numeric', month: 'short', day: 'numeric' }) +
    ' – ' + format(end, { ...(end.slice(0, 4) !== start.slice(0, 4) ? { year: 'numeric' } : {}), month: 'short', day: 'numeric' });
  return format(start, { year: 'numeric', month: 'short', day: 'numeric', weekday: 'long' });
}
type FinalReport = { at: string; summary: string; decisions: string; next: string; ids: string[]; stamps?:string[]; omittedIds?: string[]; brief?: Brief; automatic?: boolean; through?: string };
type Draft = {
  summary: string; decisions: string; next: string; finalizedAt?: string; factIds?: string[]; versions?: FinalReport[];
  dailyOmitted?: string[]; snapshot?: ReportFact[];
  weeklyThrough?: string; weeklyFeedback?: Partial<Record<WeeklyCard['kind'], WeeklyFeedback>>;
};
type EvidenceView = { rows: ReportFact[]; pool?:ReportFact[]; previous?:ReportFact; frozen?: boolean; selected?: ReportFact; claim?: Claim; related?: Claim[] };
function isWeeklyFact(row: ReportFact): row is WeeklyFact { return 'weeklyKind' in row; }
function evidenceLabel(row: ReportFact) { return !row.manual && !row.discarded && isWeeklyFact(row) ? weeklyFactLabels[row.weeklyKind] : reportFactLabel(row); }
const emptyDraft = { summary: '', decisions: '', next: '' };
function loadDraft(key: string): Draft {
  try { return { ...emptyDraft, ...JSON.parse(localValues.getItem(storeKey + key) ?? '{}') }; }
  catch { return emptyDraft; }
}
function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[value]!);
}
function monthlyReportHtml(title: string, range: string, draft: Draft, facts: ReportFact[], includeSources: boolean, charts: string, review: string) {
  const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' +
    escapeHtml(title) + '</title><style>body{color:#111111;margin:48px auto;padding:0 22px;max-width:780px;font:16px/1.7 system-ui}h2{border-top:1px solid #ddd;padding-top:16px}p{white-space:pre-wrap;overflow-wrap:anywhere}.qr-report-chart{margin:12px 0;border:1px solid #ddd;padding:10px 16px;border-radius:10px}.qr-report-bar{display:grid;grid-template-columns:1fr 2fr auto;gap:10px}.qr-report-bar meter{width:100%}.qr-report-distribution{display:flex;align-items:center;gap:16px}.qr-report-donut{display:grid;place-items:center;width:80px;height:80px;border-radius:50%;flex:none}.qr-report-donut::before{content:"";width:55px;height:55px;background:white;border-radius:50%}.qr-report-fish{width:100%;font-size:15px}@media print{article,.qr-report-chart{break-inside:avoid}.qr-report-donut{print-color-adjust:exact}}</style><h1>' +
    escapeHtml(title) + '</h1><p>' + escapeHtml(range) + '</p>' +
    ([['汇报摘要', draft.summary], ['我的判断', draft.decisions], ['下一步与待拍板', draft.next]] as const)
      .filter(([, value]) => value.trim()).map(([name, value]) => '<h2>' + name + '</h2><p>' + escapeHtml(value) + '</p>').join('') +
    review + sections.map(([name, kinds]) => {
      const rows = facts.filter(row => belongsToSection(row, kinds) && (includeSources || row.discarded || ['submission','accepted','done'].includes(row.kind)));
      return rows.length ? '<h2>' + name + '</h2>' + rows.map(row => '<article><strong>' + escapeHtml(row.title) +
        '</strong><p>' + escapeHtml(row.date) + ' · ' + reportFactLabel(row) + (row.version ? ' · v' + row.version : '') +
        (includeSources && row.detail ? '\n' + escapeHtml(recordExcerpt(row)) : '') + '</p></article>').join('') : '';
    }).join('') + (charts ? '<h2>数据图表</h2>' + charts : '') + '</html>';
  return html;
}

interface Props {
  today: string; chatDraft?:string; initialDate: string; initialPeriod?:ReportPeriod; projects: Snapshot[]; notes: KnowledgeNote[];
  onBack: () => void; onTask: (project: string, task: string, item?: string, output?: string) => void;
  onProject: (project: string) => void; onNote: (id: string, todoId?: string) => void; onIdea: (id: string) => void;
}

export function WorkReports({ today, chatDraft, initialDate, initialPeriod, projects, notes, onBack, onTask, onProject, onNote, onIdea }: Props) {
  const [period, selectPeriod] = useState<ReportPeriod>(initialPeriod||'day');
  const [date, selectDate] = useState(initialDate);
  const [evidence, showEvidence] = useState<EvidenceView>();
  const tabs = useRef<HTMLDivElement>(null);
  const sourceButton = useRef<HTMLButtonElement | null>(null);
  const closeSource = useRef<HTMLButtonElement | null>(null);
  const sourceHeading = useRef<HTMLHeadingElement | null>(null);
  const archive = useActivityReview();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { start, end } = reportRange(date, period);
  const through = end > today ? today : end;
  useConversationEntry('report',tabs,undefined,tabs,()=>{
    const ref=reportReference(projects,period,start,through);
    return {selected:'briefing',source:ref?.source,label:ref?.label};
  });
  const facts = useMemo(() => workReport(projects, notes, archive, start, through, zone, period === 'day'), [period, projects, notes, archive, start, through, zone]);
  const weeklyFacts = useMemo(() => period === 'week'
    ? weeklyWorkFacts(projects, notes, archive, start, through, zone)
    : undefined, [period, projects, notes, archive, start, through, zone]);
  const range = start === end ? start : start + ' 至 ' + end;
  const key = period + ':' + start;
  useEffect(() => { tabs.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!evidence) return;
    const visible = new Map([...facts, ...(weeklyFacts ?? [])].map(row => [row.id, row]));
    const displayed = [evidence.selected, evidence.previous].flatMap(row=>row ? [row] : []);
    if (evidence.selected && evidence.pool) displayed.push(...relatedRecords(evidence.selected,evidence.pool));
    if ([...evidence.rows,...displayed].some(row => {
      const current = visible.get(row.id);
      return current!==row && (!sameReportSource(row, current) || (!evidence.frozen && factStamp(current!) !== factStamp(row)));
    })) dismissSource();
  }, [facts, weeklyFacts, evidence]);
  const selected = evidence?.selected;
  const siblings = selected && !evidence?.claim && evidence?.pool ? relatedRecords(selected,evidence.pool) : [];
  const noteRow = evidence && !evidence.claim && !evidence.frozen && evidence.rows[0]?.kind==='note'
    && (!selected || evidence.rows.length===1) && evidence.rows.every(row=>row.note===evidence.rows[0].note && row.kind==='note')
    ? evidence.rows[0] : undefined;
  const readNote = useMemo<ReadNote>(()=>{
    const byId=new Map(notes.map(note=>[note.id,note]));
    const cache=new Map<string,string|undefined>();
    return (id,day)=>{
      const key=day+':'+id;
      if (!cache.has(key)) cache.set(key,reportNoteBodyAt(byId.get(id),day,zone));
      return cache.get(key);
    };
  },[notes,zone]);
  const body = noteRow?.note && readNote(noteRow.note,noteRow.date);
  const notePreview = body && noteRow && (!selected || body!==recordText(selected)) ? <details className="qr-record-note">
    <summary>{noteRow.date} 笔记正文 · {body.length.toLocaleString('zh-CN')} 字符</summary>
    <NoteExcerpt text={body}/>
  </details> : null;
  const sourceLabel = (row: ReportFact) => writtenUpdate(row) ? recordLabel(row) : period === 'day' ? dailyLabel(row) : evidenceLabel(row);
  const sourceDate = (row: ReportFact) => recordTime(row);
  function selectSource(row?:ReportFact, previous?:ReportFact) {
    if (!evidence) return;
    showEvidence({...evidence,selected:row,previous});
    requestAnimationFrame(()=>{
      sourceHeading.current?.focus({preventScroll:true});
      sourceHeading.current?.closest('.qr-report-source')?.scrollTo({top:0});
    });
  }
  function dismissSource() {
    showEvidence(undefined);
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
    if (row.todoId && row.note) onNote(row.note,row.todoId);
    else if (row.project && row.task) onTask(row.project, row.task, row.item, row.output);
    else if (row.project) onProject(row.project);
    else if (row.note) (row.kind === 'idea' ? onIdea : onNote)(row.note);
  }
  const usage = period !== 'month' ? [] : Object.entries(archive?.usage ?? {}).filter(([day]) => day >= start && day <= through);
  function backFromSource() {
    if (evidence?.previous) selectSource(evidence.previous);
    else if (evidence?.claim && selected && evidence.rows.length > 1) selectSource();
    else dismissSource();
  }
  return <section className="qr-report" data-period={period} aria-label="工作汇报">
    <div className="qr-report-layout" data-evidence={!!evidence}>
      <main className="qr-report-reading">
        <header className="qr-report-top qd-centered-header"><button type="button" className="qr-report-back qd-header-start" aria-label="返回首页" onClick={onBack}><Icon name="chevron-left" size={18}/></button>
          <div className="qr-report-tabs qd-header-controls qd-header-center" role="tablist" aria-label="报告周期" ref={tabs}>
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
          <TemporaryButton className="qr-report-back qd-header-end"/>
        </header>
        <div className="qr-report-page">
          <h1>{period === 'month' ? '工作月报' : '工作汇报'}</h1>
          <div className="qr-report-date">
            <button type="button" aria-label="上一期" onClick={() => { shift(-1); showEvidence(undefined); }}><Icon name="chevron-left" size={18}/></button>
            <label className="qr-report-date-picker"><Icon name="calendar" size={15}/><span>{displayDate(start, end, period)}</span>
              <input type="date" aria-label="报告日期" value={date} max={today} onChange={event => {
                if (event.target.value && event.target.value <= today) { selectDate(event.target.value); showEvidence(undefined); }
              }}/>
            </label>
            <button type="button" aria-label="下一期" disabled={end >= today} onClick={() => { shift(1); showEvidence(undefined); }}><Icon name="chevron-right" size={18}/></button>
          </div>
          <ReportBody key={key} storageId={key} readNote={readNote} chatDraft={initialPeriod===period&&initialDate===start?chatDraft:undefined} period={period} title={periodNames[period]} range={range} start={start} end={end} through={through}
            facts={facts} weeklyFacts={weeklyFacts} usage={usage} monthly={period === 'month' ? archive?.reports[start.slice(0, 7)] : undefined} open={(rows, button, claim, related, frozen, pool) => {
              sourceButton.current = button;
              showEvidence({ rows, claim, related, frozen, pool, selected: rows.length === 1 ? rows[0] : undefined });
              closeSource.current?.focus();
            }}/>
        </div>
      </main>
      {evidence && <ModalDialog aria-label="证据详情" className="qr-report-drawer"
        onDismiss={backFromSource} returnFocus={sourceButton} initialFocus=".qr-report-back"
        dismissOnBackdrop onBackdropDismiss={dismissSource}>
        <aside className="qr-report-source" aria-label="证据详情">
        <header><button data-qd-dismiss className="qr-report-back" ref={closeSource} type="button" aria-label="关闭证据" onClick={dismissSource}><Icon name="close" size={18}/></button><span>{evidence.claim ? '相关记录' : '证据详情'}</span></header>
        <div className="qr-report-source-content">
          {selected ? <>
            {(evidence.rows.length > 1 || evidence.previous) && <button className="qr-report-evidence-back" type="button"
              onClick={()=>selectSource(evidence.previous)}><Icon name="chevron-left" size={15}/>{evidence.previous?'返回原记录':'返回记录列表'}</button>}
            <h2 ref={sourceHeading} tabIndex={-1}>{evidence.claim?.title || selected.title}</h2>
            {evidence.claim && <ClaimDetail claim={evidence.claim} related={evidence.related}/>}
            {evidence.claim && selected.title !== evidence.claim.title && <h3>{selected.title}</h3>}
            <p className="qr-report-tags">{[sourceLabel(selected), sourceDate(selected), selected.projectName, selected.subprojectName, selected.version && 'v' + selected.version].filter(Boolean).map((item, index) => <span key={index}>{item}</span>)}</p>
            {writtenUpdate(selected) && !evidence.claim ? <p className="qr-record-original">{selected.detail}</p> : selected.detail ? evidence.claim ? <details className="q-review-original"><summary>原文摘录</summary>
              <NoteExcerpt text={selected.detail}/></details> : <NoteExcerpt text={selected.detail}/>
              : !isWeeklyFact(selected) && <p className="qr-report-copy">这条记录没有正文。</p>}
            {isWeeklyFact(selected) && (selected.before || selected.after) && <dl className="qr-report-evidence-change">
              {selected.before && <><dt>修改前</dt><dd>{selected.before}</dd></>}
              {selected.after && <><dt>修改后</dt><dd>{selected.after}</dd></>}
            </dl>}
            {notePreview}
            {selected.nextSteps?.map((step,index)=>!selected.detail.includes('下一步 · '+step) && <p className="qr-record-steps" key={index}>下一步 · {step}</p>)}
            {selected.rescheduledFor && <p className="qr-record-steps">调整至 {new Date(selected.rescheduledFor).toLocaleString('zh-CN')}</p>}
            {selected.goal && <details><summary>任务目标与背景</summary><p className="qr-report-copy">{selected.goal}</p></details>}
            {(selected.project || selected.note) && <button className="qr-report-source-link" type="button" onClick={() => openSource(selected)}>打开来源 <Icon name="external" size={15}/></button>}
            {siblings.length>0 && <section className="qr-record-siblings" aria-label="同一事项的记录">
              <h3>本期同一事项的其他记录 · {siblings.length} 条</h3>
              <ul className="qr-report-evidence-list">{siblings.map(row=><li key={row.id}>
                <button className="qr-report-fact" type="button" onClick={()=>selectSource(row,evidence.previous??selected)}>
                  <span><strong>{dailyExcerpt(recordText(row),100)||row.title}</strong>
                    <small>{sourceDate(row)} · {sourceLabel(row)}</small></span><Icon name="chevron-right" size={15}/>
                </button>
              </li>)}</ul>
            </section>}
          </> : <>
            <h2 ref={sourceHeading} tabIndex={-1}>{evidence.claim?.title || noteRow?.title || '相关记录'}</h2>
            {noteRow && <>
              <button type="button" className="qr-report-source-link" onClick={()=>openSource(noteRow)}>打开笔记 <Icon name="external" size={15}/></button>
              {notePreview}
              <h3>笔记修订 · {evidence.rows.length} 条</h3>
            </>}
            {evidence.claim && <ClaimDetail claim={evidence.claim} related={evidence.related}/>}
            {evidence.claim && <h3>原文摘录</h3>}
            <ul className="qr-report-evidence-list">{evidence.rows.map(row => <li key={row.id}>
              <button type="button" className="qr-report-fact" onClick={()=>selectSource(row)}>
                <span><strong>{noteRow ? dailyExcerpt(recordText(row),100) || row.title : evidence.claim || period!=='day' ? row.title : dailyExcerpt(row.detail,78) || row.title}</strong>
                {!noteRow && (evidence.claim || period!=='day') && recordText(row) && <span>{dailyExcerpt(recordText(row),100)}</span>}
                <small>{[sourceDate(row), row.projectName, sourceLabel(row)].filter(Boolean).join(' · ')}</small></span>
              <Icon name="chevron-right" size={15}/></button>
            </li>)}</ul>
          </>}
        </div>
        </aside>
      </ModalDialog>}
    </div>
  </section>;
}

function ReportBody({ storageId, readNote, chatDraft, period, title, range, start, end, through, facts, weeklyFacts, usage, monthly, open: showRecords }: {
  storageId: string; readNote:ReadNote; chatDraft?:string; period: ReportPeriod; title: string; range: string; start: string; end: string; through: string;
  facts: ReportFact[]; weeklyFacts?: WeeklyFact[];
  usage: [string, ActivityUsage[string]][];
  monthly?: MonthlyActivityReport;
  open: (rows: ReportFact[], trigger: HTMLButtonElement, claim?: Claim, related?: Claim[], frozen?: boolean, pool?: ReportFact[]) => void;
}) {
  const [draft, setDraft] = useState(() => loadDraft(storageId));
  const [incoming,accept] = useState(()=>draft.summary.includes(chatDraft||'')?undefined:chatDraft);
  const [editing, edit] = useState(!!incoming&&!draft.finalizedAt);
  const [share, setShare] = useState(false);
  const [exportNames, setExportNames] = useState(false);
  const [exportSources,setExportSources] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [savedPath, setSavedPath] = useState('');
  const [error, setError] = useState('');
  const chartSection = useRef<HTMLElement>(null);
  const final = draft.finalizedAt ? draft.versions?.at(-1) : undefined;
  const edition = useMemo(() => draft.finalizedAt ? reportEdition(
    final?.at === draft.finalizedAt ? final : {ids: draft.factIds ?? []},
    draft.snapshot, weeklyFacts ?? facts, weeklyFacts ? facts : [],
  ) : undefined, [draft.finalizedAt, draft.factIds, draft.snapshot, final, facts, weeklyFacts]);
  const rows = edition?.rows ?? weeklyFacts ?? facts;
  const delta = edition?.delta;
  const blockedShare = !!edition && (edition.blocked || !final || !final.stamps || final.at !== draft.finalizedAt);
  useEffect(() => { if (blockedShare) { setShare(false); setSavedPath(''); } }, [blockedShare]);
  const day = useMemo(() => period === 'day' ? dailyWorkReport(rows, draft.dailyOmitted) : undefined, [period, rows, draft.dailyOmitted]);
  const allDaily = day && editing ? dailyWorkReport(rows) : undefined;
  const reportEnd = final?.through || (draft.finalizedAt && draft.weeklyThrough) || through;
  const admitted = useMemo(() => visibleReportRows(rows, day), [rows, day]);
  const projects = useMemo(() => reviewProjects(admitted), [admitted]);
  const scope = useMemo(() => briefScope(period, start, reportEnd, day ? visibleReportRows(rows, {...day, context: [], next: []}) : rows,
    !!draft.dailyOmitted?.length, final?.brief?.key), [period, start, reportEnd, day, rows, draft.dailyOmitted, final?.brief?.key]);
  const agent = useReportBrief(scope, editing, !!draft.finalizedAt, blockedShare ? undefined : final?.brief);
  const {claims, shifts} = useMemo(() => bindReview(scope, agent.brief), [scope, agent.brief]);
  const daily = useMemo(() => day && summarizeDay(day, claims), [day, claims]);
  const overview = useMemo(() => reportOverview(period, start, end, reportEnd, admitted, daily), [period, start, end, reportEnd, admitted, daily]);
  const open: OpenEvidence = (sources, trigger, claim) => showRecords(sources, trigger, claim, claim && !isPlace(claim) ?
    claims.filter(entry => isPlace(entry) && entry.rows.some(row => claim.rows.includes(row))) : undefined, !!edition, claim ? undefined : admitted);
  const weekly = useMemo(() => weeklyFacts ? weeklyWorkReport(rows.filter(isWeeklyFact), start, reportEnd) : undefined,
    [weeklyFacts, rows, start, reportEnd]);
  const legacyWeeklyRows = weekly && draft.finalizedAt ? rows.filter(row => !isWeeklyFact(row)) : [];
  const monthlyRows = period === 'month' ? rows : [];
  const unique = taskCount;
  const {accepted, submitted} = deliveryReview(monthlyRows);
  const acceptedDeliveries = accepted.length;
  const submittedDeliveries = submitted.length;
  const advanced = unique(monthlyRows.filter(showsProgress));
  const keys = new Map<string, { name: string; facts: ReportFact[] }>();
  for (const row of monthlyRows) if (row.task && row.project) {
    const key = row.project + ':' + row.task;
    const entry = keys.get(key) ?? { name: row.projectName || '项目', facts: [] };
    entry.facts.push(row); keys.set(key, entry);
  }
  const activityByProject = new Map<string, { name: string; total: number }>();
  for (const entry of keys.values()) if (entry.facts.some(showsProgress)) {
    const id = entry.facts[0].project!;
    const count = activityByProject.get(id) ?? { name: entry.name, total: 0 };
    activityByProject.set(id, { ...count, total: count.total + 1 });
  }
  const monthlyRecordSummary = useMemo(() => period==='month' ? recordSummary(rows) : '',[period,rows]);
  const automaticSummary = monthlyRows.length
    ? '本期有进展的项目任务共 ' + advanced + ' 项，提交 ' + submittedDeliveries + ' 项独立成果，' + acceptedDeliveries + ' 项成果有验收通过记录。' +
      (monthlyRecordSummary?'\n'+monthlyRecordSummary+'。':'') +
      (accepted.length ? '\n已验收：' + [...new Set(accepted.map(row => row.title))].slice(0, 3).join('、') + '。' : '')
    : '本期没有可汇报的工作记录。';
  const lines = daily ? claims.filter(item => item.kind === 'project') :
    (weekly ? ['overview'] : ['delivery', 'overview', 'follow']).flatMap(kind => claims.filter(item => item.kind === kind).slice(0, weekly ? 4 : 1));
  const agentSummary = lines.map(item => item.text).join('\n');
  const generatedSummary = agentSummary || (daily ? '' : weekly ? weekly.summary.join('\n') : automaticSummary);
  // Automatic prose must pass today's validation, even when loading a saved brief.
  const editedSummary = final && !final.automatic ? final.summary : draft.summary;
  const summary = editedSummary || generatedSummary;
  const versions = draft.versions?.map(version => version.automatic
    ? {...version, summary: version === final && !blockedShare ? generatedSummary : ''} : version);
  const manualOrFallback = editedSummary || (agentSummary ? '' : generatedSummary);
  const progressCount = taskCount(weekly?.cards.find(card => card.kind === 'progress')?.evidence ?? []);
  const dayDraft = { ...draft, summary, next: [draft.next, dailyNextSteps(claims)].filter(Boolean).join('\n') };
  const dayText = daily ? dailyReportText(range, daily, dayDraft) : '';
  const noDayContent = !!daily && !summary.trim() && !draft.decisions.trim() && !draft.next.trim() &&
    !Object.values(daily).some(topics => topics.length && topics[0].section !== 'context');
  const evidenceOnly = noDayContent && admitted.some(row=>row.kind==='note'||row.kind==='schedule');
  const returning = unique(monthlyRows.filter(row => row.kind === 'revision'));
  const blocked = unique(monthlyRows.filter(row => row.kind === 'block'));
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
  function save(value: Draft): boolean {
    try {
      localValues.setItem(storeKey + storageId, JSON.stringify(value));
      setDraft(value); setError(''); return true;
    } catch (reason) {
      // Constrained browser storage can retain a verifiable signature-only edition.
      if (value.snapshot && reason instanceof DOMException && reason.name === 'QuotaExceededError') {
        return save({...value, snapshot: undefined});
      }
      setError('保存暂未完成，请重试。'); return false;
    }
  }
  function revise() {
    if (save({...draft, finalizedAt: undefined, factIds: undefined, snapshot: undefined, weeklyThrough: undefined})) {
      setShare(false); setSavedPath(''); edit(true);
    }
  }
  function finalize() {
    const last = Date.parse(draft.versions?.at(-1)?.at ?? '');
    const at = new Date(Math.max(Date.now(), Number.isFinite(last) ? last + 1 : 0)).toISOString();
    const {snapshot, evidence} = freezeEvidence(rows, admitted);
    const version: FinalReport = {
      at, summary, decisions: draft.decisions, next: draft.next, ...evidence,
      through: reportEnd, brief: agent.brief, automatic: !draft.summary,
    };
    if (save({...draft, finalizedAt: at, factIds: evidence.ids, weeklyThrough: weekly ? through : undefined, snapshot,
      versions: [...(draft.versions ?? []), version].slice(-20)})) {
      setShare(false); setSavedPath(''); edit(false);
    }
  }
  const groups = sections.map(([heading, kinds], index) => ({
    heading, icon: sectionIcons[index], id: 'qr-section-' + index,
    items: monthlyRows.filter(row => belongsToSection(row, kinds)),
  }));
  return <>
      <div className="qr-report-actions">
        {daily && !editing && <CopyDailyReport text={dayText} disabled={noDayContent || blockedShare}/>}
        {reportEnd < end && <small className="qr-report-week-through">截至 {reportEnd.slice(5).replace('-', '/')}</small>}
        {draft.finalizedAt && <span className="qr-day-final">已定稿</span>}
        {draft.finalizedAt ? <button className="qr-report-primary" type="button" onClick={revise}><Icon name="pencil" size={16}/>继续修订</button>
          : <><button type="button" className="qr-report-primary" aria-expanded={editing} onClick={() => { setShare(false); if(editing)accept(undefined); edit(!editing); }}><Icon name="pencil" size={16}/>{editing ? '退出编辑' : '编辑汇报'}</button>
            <button type="button" disabled={editing || (daily ? noDayContent && !evidenceOnly : !rows.length && !draft.summary.trim())} onClick={finalize}>定稿</button></>}
        <button type="button" disabled={editing || (noDayContent && !evidenceOnly) || blockedShare} aria-expanded={share} onClick={() => { setExportNames(false); setExportSources(false); setShare(!share); }}><Icon name="external" size={15}/>导出 HTML</button>
      </div>
    <article role="tabpanel" aria-labelledby={'qr-tab-' + period} id="qr-report-panel" className="qr-report-panel">
    {error && <p role="alert">{error}</p>}
    {savedPath && <p role="status">已保存到 {savedPath}</p>}
    {blockedShare && <p className="qr-report-locked" role="status"><Icon name="lock" size={16}/>
      {delta?.removed ? '部分定稿来源已不可用。' : '这份定稿无法核实原始版本。'}为避免误发，已暂停复制和导出。请继续修订并核对内容。</p>}
    {!blockedShare && !!delta?.total && <p className="qr-report-pinned" role="status">
      <Icon name="check-circle" size={16}/>复制和导出保留定稿时的内容。要纳入变化，请继续修订。</p>}
    {delta&&delta.total>0&&<details className="qr-report-delta">
      <summary>定稿后有 {delta.total} 条变化<span>{[delta.added.length?'新增 '+delta.added.length:'',delta.changed.length?'更新 '+delta.changed.length:'',delta.removed?'不可用 '+delta.removed:''].filter(Boolean).join(' · ')}</span></summary>
      {[...delta.added,...delta.changed].slice(0,12).map(f=><button type="button" key={f.id} onClick={e=>showRecords([f],e.currentTarget)}>
        <small>{delta.added.includes(f)?'新增':'更新'} · {f.date}</small><span>{f.title}</span><Icon name="chevron-right" size={13}/></button>)}
      {delta.removed>0&&<p>{delta.removed} 条旧依据已不可用，请复核对应结论。</p>}
      <p>修订会重新汇总当前记录，保留手写内容和上版定稿。</p>
      <button type="button" className="qr-report-refresh" onClick={revise}><Icon name="pencil" size={14}/>按最新记录修订</button>
    </details>}
    {share && !blockedShare && <form className="qr-report-export" aria-label="HTML 导出选项" onSubmit={async event => {
      event.preventDefault();
      if (exporting || blockedShare) return;
      const options = new FormData(event.currentTarget);
      let html: string;
      if (daily) {
        html = dailyReportHtml(range, daily, dayDraft, options.has('sources'),
          reviewHtml(period, projects, claims, escapeHtml));
      } else if (weekly) {
        const includedCards = weekly.cards.filter(card => draft.weeklyFeedback?.[card.kind] !== 'ignored');
        const omittedRows = new Set(weekly.cards.filter(card=>!includedCards.includes(card)).flatMap(card=>card.evidence.map(r=>r.id)));
        for (const card of includedCards) for (const row of card.evidence) omittedRows.delete(row.id);
        html = weeklyReportHtml(range, reportEnd, end,
          { ...draft, summary: options.has('behavior') ? summary : draft.summary },
          { ...weekly, cards: includedCards }, rows.filter(r=>!omittedRows.has(r.id)), {
            names: options.has('names'), behavior: options.has('behavior'), excerpts: options.has('sources'),
          }, options.has('names') && options.has('behavior') ? reviewHtml(period, projects, claims, escapeHtml, shifts) : '');
      } else {
        const charts = [...(chartSection.current?.querySelectorAll('.qr-report-chart') ?? [])].map(chart => chart.outerHTML).join('');
        html = monthlyReportHtml('工作' + title, range + (reportEnd < end ? ' · 截至 ' + reportEnd : ''), { ...draft, summary }, rows, options.has('sources'), charts, reviewHtml(period, projects, claims, escapeHtml));
      }
      html = reportCover(html, overview, !weekly || options.has('behavior'));
      const first = admitted[0]?.project;
      const projectId = first && admitted.every(row => row.project === first) ? first : undefined;
      setExporting(true); setSavedPath(''); setError('');
      try {
        setSavedPath(await saveProjectDocument({title:title+' '+range,format:'html',text:html,projectId}));
        setShare(false);
      } catch (reason) { setError(reason instanceof Error ? reason.message : '汇报保存失败。'); }
      finally { setExporting(false); }
    }}>
      <p className="qr-export-privacy"><Icon name="lock" size={14}/>自动汇总已排除「记给自己」。请核对手写内容。</p>
      {weekly && <>
        <label><input type="checkbox" name="names" checked={exportNames} onChange={event => setExportNames(event.currentTarget.checked)}/> 包含项目、任务名称和汇报正文</label>
        <label><input type="checkbox" name="behavior"/> 包含行为图表与建议</label>
      </>}
      <label><input type="checkbox" name="sources" checked={exportSources} onChange={e=>setExportSources(e.target.checked)} required={evidenceOnly} disabled={!!weekly && !exportNames}/> 包含证据摘录（含进展原文、日程和笔记）</label>
      <button type="submit" disabled={exporting || (evidenceOnly && !exportSources)}>下载报告</button>
    </form>}
    {editing && !draft.finalizedAt && <form className="qr-report-editor" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const entered = String(data.get('summary'));
      const savedSummary = !draft.summary && entered === generatedSummary ? '' : entered;
      const included = new Set(data.getAll('include'));
      const dailyOmitted = allDaily && Object.values(allDaily).flat()
        .filter(item => item.section !== 'context' && !included.has(item.id)).map(item => item.id);
      if (save({ ...draft, dailyOmitted, summary: savedSummary, decisions: String(data.get('decisions')), next: String(data.get('next')) })){accept(undefined);edit(false)}
    }}>
      <label>汇报摘要<textarea name="summary" autoFocus={!!daily} defaultValue={incoming?[draft.summary,incoming].filter(Boolean).join('\n\n'):draft.summary || generatedSummary} rows={daily ? 2 : 4}
        placeholder={daily ? '今天解决了什么问题，产生了什么影响？' : undefined}/></label>
      <label>我的判断<textarea name="decisions" defaultValue={draft.decisions} rows={daily ? 2 : 3}
        placeholder={daily ? '做了什么选择，为什么？' : undefined}/></label>
      <label>下一步与待拍板<textarea name="next" defaultValue={draft.next} rows={daily ? 2 : 3}
        placeholder={daily ? '明天谁来做什么，需要谁在何时决定？' : undefined}/></label>
      {allDaily && <DailyChecklist all={allDaily} omitted={draft.dailyOmitted ?? []}/>}
      <button className="qr-report-primary" type="submit">保存草稿</button>
    </form>}
    {!editing && !blockedShare && <ReportLandscape view={overview} open={open}/>}
    {!editing && <ReportRecords rows={admitted} period={period} open={open} readNote={edition?undefined:readNote}/>}
    {!editing && <ProjectReview open={open} rows={admitted} period={period} projects={projects} progressCount={progressCount}
      claims={claims} shifts={shifts} agent={agent} summary={daily ? '' : manualOrFallback}/>}
    {!daily && !editing && (draft.decisions || draft.next) && <section className="qr-report-section qr-report-week-notes">
      {draft.decisions && <><h3>我的判断</h3><p className="qr-report-copy">{draft.decisions}</p></>}
      {draft.next && <><h3>下一步与待拍板</h3><p className="qr-report-copy">{draft.next}</p></>}
    </section>}
    {daily ? !editing && <>
      <DailyReportView model={daily} claims={claims} draft={{...draft, summary: editedSummary}} open={open} finalized={!!draft.finalizedAt} edit={() => {setShare(false); edit(true);}}/>
      <ReportHistory versions={versions}/>
    </> : weekly ? <>
      <details className="q-review-more"><summary>本周交付、统计与建议</summary>
      <WeeklyReportView model={weekly} open={open} feedback={draft.weeklyFeedback}
        onFeedback={draft.finalizedAt ? undefined : (kind, value) => {
          const feedback = { ...draft.weeklyFeedback };
          if (feedback[kind] === value) delete feedback[kind];
          else feedback[kind] = value;
          save({ ...draft, weeklyFeedback: feedback });
        }}/></details>
      {(draft.versions?.length || legacyWeeklyRows.length > 0) ? <section className="qr-report-section qr-report-week-notes">
        {legacyWeeklyRows.length > 0 && <details><summary>原定稿记录</summary>
          {legacyWeeklyRows.map(row => <button key={row.id} type="button" className="qr-report-fact" onClick={event => open([row], event.currentTarget)}>
            <span><strong>{row.title}</strong><small>{row.date} · {evidenceLabel(row)}</small></span><Icon name="chevron-right" size={15}/>
          </button>)}
        </details>}
        <ReportHistory versions={versions}/>
      </section> : null}
    </> : <>
    <details className="q-review-more"><summary>全部记录与使用统计</summary>
    <div className="qr-report-columns">
    <div className="qr-report-story">
    {prominent.length > 0 && <section className="qr-report-section"><h3>重点关注 <small>{prominent.length}</small></h3>
      {prominent.map(entry => {
        const row = entry.facts.find(item => item.kind === 'block' || item.kind === 'revision') ??
          entry.facts.find(item => item.kind === 'accepted' || item.kind === 'submission') ?? entry.facts[0];
        return <button className="qr-report-fact" key={row.project + ':' + row.task} type="button" onClick={event => open([row], event.currentTarget)}>
          <span><strong>{row.title}</strong><small>{entry.name} · {reportFactLabel(row)} · {entry.facts.length} 条记录</small></span><Icon name="chevron-right" size={15}/>
        </button>;
      })}</section>}
    {groups.map(({ heading, id, items: group }) => group.length > 0 &&
      <section className="qr-report-section" key={id} id={id} tabIndex={-1}><h3>{heading} <small>{group.length}</small></h3>
        {group.map(row => <button type="button" key={row.id} className="qr-report-fact" onClick={event => open([row], event.currentTarget)}>
          <span><strong>{row.title}</strong>
            <small>{[row.date, row.projectName, reportFactLabel(row), row.version && 'v' + row.version].filter(Boolean).join(' · ')}</small></span>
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
        <ActivityRibbon usage={usage} modules={Object.keys(moduleNames) as ActivityModule[]}/>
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
    </div></details>
    <ReportHistory versions={versions}/>
    </>}
    </article>
  </>;
}

function ReportHistory({ versions }: { versions?: FinalReport[] }) {
  if (!versions?.length) return null;
  return <details><summary>定稿记录 · {versions.length} 版</summary>
    {[...versions].reverse().map(version => <details key={version.at}>
      <summary>{new Date(version.at).toLocaleString('zh-CN')} · {version.ids.length} 条来源</summary>
      {version.summary && <p className="qr-report-copy">{version.summary}</p>}
      {version.decisions && <p className="qr-report-copy">{version.decisions}</p>}
      {version.next && <p className="qr-report-copy">{version.next}</p>}
    </details>)}
  </details>;
}
