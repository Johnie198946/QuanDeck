import {recordExcerpt} from '../../data/reportRecords';
import {useEffect, useState} from 'react';
import type {ReportFact} from '../../data/workReport';
import {isPlace, type Claim} from '../../data/reportBrief';
import {InsightText, reportPlaceIcon, type OpenEvidence as OpenSource} from './ReportClaim';
import {dailyHeadings, dailyLabel, dailyReportSections, type DailyReport, type DailyDraft, type DailySection, type DailyTopic} from '../../data/dailyWorkReport';
import {Icon, type IconName} from '../ui/Icon';
import {StatusPill} from '../ui/StatusPill';
import './daily-report.css';

const symbols = {delivered: 'check-circle', progress: 'clock', decisions: 'check-square', attention: 'alert', next: 'arrow-right', closed: 'pause', context: 'folder'} as const satisfies Record<DailySection, IconName>;
function Topic({item, open, claims}: {item: DailyTopic; open: OpenSource; claims: Claim[]}) {
  const {rows, title, section, label} = item;
  const status = section === 'closed' ? 'paused' : section === 'attention' ? 'waiting_reply' : section === 'progress' ? 'running'
    : rows[0].kind === 'submission' ? 'acknowledged' : 'done';
  const isNext = section === 'next';
  const related = claims.filter(claim => claim.rows.some(source => rows.some(row => source.id === row.id)));
  const topic = related.find(claim => claim.kind === 'topic' && claim.text === item.detail && claim.title === title);
  const place = related.find(isPlace);
  const icon = place ? reportPlaceIcon(place.kind, place.title) : /航班|机场|飞机/.test(title) ? 'airplane' : symbols[section];
  return <button type="button" className="qr-day-topic" onClick={event => open(rows, event.currentTarget, topic)}>
    <span className="qr-day-icon"><Icon name={icon} size={18}/></span>
    <span className="qr-day-body">
      <span className="qr-day-subject">
        <strong>{isNext ? item.detail : title}</strong>
        {!isNext && section !== 'context' && section !== 'decisions' && <StatusPill view={status} label={label}/>}
      </span>
      {!isNext && item.detail && <span className="qr-day-detail">{topic ? <InsightText claim={topic}/> : item.detail}</span>}
      <span className="qr-day-meta">
        {[item.project !== title && item.project, isNext && title, section === 'context' && label,
          !topic && !isNext && item.detail && '记录摘录', rows.length + ' 条记录'].filter(Boolean).join(' · ')}
      </span>
    </span>
    <Icon name="chevron-right" size={15}/>
  </button>;
}

export function DailyReportView({model, draft, open, edit, finalized, claims}: {
  claims: Claim[];
  model: DailyReport; draft: DailyDraft; open: OpenSource; edit: () => void; finalized: boolean;
}) {
  function section(key: DailySection, extra?: string) {
    const topics = model[key];
    if (!topics.length && !extra?.trim()) return null;
    return <section className="qr-day-section" data-kind={key}>
      <h3><Icon name={symbols[key]} size={18}/>{key === 'decisions' && extra?.trim() ? '判断与决定' : dailyHeadings[key]}
        {topics.length > 0 && !extra?.trim() && <small>{topics.length}</small>}
      </h3>
      {extra?.trim() && <p className="qr-report-copy">{extra}</p>}
      {topics.map(item => <Topic key={item.id} item={item} open={open} claims={claims}/>)}
    </section>;
  }
  const outcomes = section('delivered'), progress = section('progress');
  const decisions = section('decisions', draft.decisions), attention = section('attention');
  const next = section('next', draft.next), closed = section('closed');
  const empty = !outcomes && !progress && !decisions && !closed && !attention && !next && !draft.summary.trim();
  return <div className="qr-day">
    {draft.summary.trim() && <p className="qr-day-lead">{draft.summary}</p>}
    {empty && model.context.length ? null : empty ? <section className="qr-day-empty">
      <Icon name="pencil" size={22}/>
      <h2>这一天还没有汇报内容</h2>
      {!finalized && <button type="button" onClick={edit}>写下今日成果</button>}
    </section> : <div className="qr-day-grid">
      <div>{outcomes}{progress}{decisions}{closed}</div>
      <div>{attention}{next}{!next && !finalized && <button type="button" className="qr-day-add" onClick={edit}><Icon name="plus" size={15}/>补充下一步安排</button>}</div>
    </div>}
    {model.context.length > 0 && <details className="qr-day-context">
      <summary>其他记录 · {model.context.length} 项</summary>
      {model.context.map(item => <Topic key={item.id} item={item} open={open} claims={claims}/>)}
    </details>}
  </div>;
}

export function DailyChecklist({all, omitted}: {all: DailyReport; omitted: string[]}) {
  const topics = Object.values(all).flat().filter(topic => topic.section !== 'context');
  return topics.length ? <fieldset className="qr-day-select">
    <legend>纳入日报</legend>
    {topics.map(item => <label key={item.id}>
      <input type="checkbox" name="include" value={item.id} defaultChecked={!omitted.includes(item.id)}/>
      <span><small>{item.project || dailyHeadings[item.section]} · {item.label}</small>
        {item.section === 'next' ? item.detail : item.title}</span>
    </label>)}
  </fieldset> : null;
}

export function CopyDailyReport({text, disabled}: {text: string; disabled: boolean}) {
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 2200);
    return () => window.clearTimeout(timer);
  }, [message]);
  return <button type="button" aria-live="polite" disabled={disabled} onClick={async () => {
    try { await navigator.clipboard.writeText(text); setMessage('已复制'); }
    catch { setMessage('复制失败'); }
  }}><Icon name={message === '已复制' ? 'check' : 'copy'} size={15}/>{message || '复制日报'}</button>;
}

export function dailyReportHtml(date: string, model: DailyReport, draft: DailyDraft, evidence: boolean, review = '') {
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const heading = '工作日报 · ' + date;
  const rows = new Map<string, ReportFact>();
  for (const item of Object.values(model).flat()) {
    for (const row of item.rows) {
      if (!row.privateMemo && (item.section !== 'context' || row.kind==='note' || row.kind==='schedule'))
        rows.set(row.id, row);
    }
  }
  const steps = new Set(model.next.flatMap(topic=>topic.rows.map(row=>row.id)));
  const body = dailyReportSections(model, draft);
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
    '<title>' + escape(heading) + '</title><style>body{max-width:760px;margin:5vh auto;padding:0 22px;color:#111;font:16px/1.8 system-ui}h1{font-size:24px}article{border-top:1px solid #ddd;padding:16px 0}p{white-space:pre-wrap;overflow-wrap:anywhere}h2{font-size:19px}summary{cursor:pointer}</style>' +
    '<h1>' + escape(heading) + '</h1>' +
    body.map(({heading, lines}) => '<article>' + (heading ? '<h2>' + escape(heading) + '</h2>' : '') +
      lines.map(line => '<p>' + escape(line) + '</p>').join('') + '</article>').join('') +
    review + (evidence && rows.size ? '<details><summary>证据摘录</summary>' + [...rows.values()].map(row => '<article><b>' +
      escape(row.title) + ' · ' + dailyLabel(row) + '</b><p>' + escape(recordExcerpt(row,steps.has(row.id))) + '</p></article>').join('') + '</details>' : '') + '</html>';
}
