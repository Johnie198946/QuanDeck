import {useMemo, useState} from 'react';
import {dailyExcerpt} from '../../data/dailyWorkReport';
import {recordText, recordTypes, reportRecords, writtenUpdate, type ReadNote, type RecordGroup, type RecordType} from '../../data/reportRecords';
import {reportFactLabel, type ReportFact, type ReportPeriod} from '../../data/workReport';
import {weeklyFactLabels} from '../../data/weeklyWorkFacts';
import {weeklyKind} from '../../data/reportReview';
import {Icon} from '../ui/Icon';
import type {OpenEvidence} from './ReportClaim';
import './report-records.css';

const types = Object.keys(recordTypes) as RecordType[];
const localTime = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function recordTime(row:ReportFact, short=false) {
  const time = row.allDay ? '全天' : row.at && row.at.length>10 && Number.isFinite(Date.parse(row.at))
    ? localTime.format(Date.parse(row.at)) : '';
  return [short ? row.date.slice(5).replace('-','/') : row.date, time].filter(Boolean).join(' ');
}

export function recordLabel(row:ReportFact) {
  if (writtenUpdate(row)) return row.correction ? '更正进展' : row.todoId ? '待办进展' : row.planId ? '日程进展' : '手写进展';
  const kind=weeklyKind(row);
  return kind && !row.manual && !row.discarded && !row.action ? weeklyFactLabels[kind] : reportFactLabel(row);
}

function RecordRow({group,type,open}:{group:RecordGroup;type:RecordType;open:OpenEvidence}) {
  const {rows}=group, last=rows[0];
  const update=rows.find(writtenUpdate);
  const lead=update ?? (type==='notes' ? rows.find(row=>recordText(row).length>=12) : undefined) ?? last;
  const title=type==='tasks' ? lead.taskTitle || lead.title : lead.title;
  const detail=dailyExcerpt(recordText(lead),140);
  return <li>
    <button type="button" className="qr-record-row" onClick={event=>open(rows,event.currentTarget)}>
      <time dateTime={last.at||last.date}>{recordTime(last,true)}</time>
      <span className="qr-record-text">
        <strong>{title}</strong>
        {detail && detail!==title && <span>{lead!==last && update && '进展 · '}{detail}</span>}
      </span>
      <small>{[lead.projectName,recordLabel(last),rows.length>1 && (last.kind==='note'?'查看修订':rows.length+' 条记录')].filter(Boolean).join(' · ')}</small>
      <Icon name="chevron-right" size={14}/>
    </button>
  </li>;
}

/** Independent of the optional Agent brief and its input size. Only the
 * admitted records of the currently displayed edition can be opened here. */
export function ReportRecords({rows,period,open,readNote}:{rows:ReportFact[];period:ReportPeriod;open:OpenEvidence;readNote?:ReadNote}) {
  const [day,setDay]=useState(''), [query,setQuery]=useState('');
  const [selected,select]=useState<RecordType>(), [limit,setLimit]=useState(4);
  const days=useMemo(()=>[...new Set(rows.map(r=>r.date))].sort().reverse(),[rows]);
  const date=days.includes(day)?day:'';
  const records=useMemo(()=>reportRecords(rows,date,query,readNote),[rows,date,query,readNote]);
  const active=selected ?? types.find(type=>records[type].length) ?? 'all';
  const shown=records[active];
  if (!days.length) return null;
  return <section aria-label="工作记录" className="qr-records">
    <div className="qr-record-controls">
      <h3><Icon name="list-bullets" size={17}/>工作记录</h3>
      {period!=='day' && <label className="qr-record-date"><Icon name="calendar" size={14}/>
        <select aria-label="筛选记录日期" value={date} onChange={e=>{setDay(e.target.value);select(undefined);setLimit(4);}}>
          <option value="">全部日期</option>
          {days.map(d=><option key={d} value={d}>{d.slice(5).replace('-','/')}</option>)}
        </select>
      </label>}
      <label className="qr-record-search"><Icon name="search" size={15}/>
        <input type="search" aria-label="搜索工作记录" placeholder="搜索标题或原文" value={query}
          onChange={e=>{setQuery(e.target.value);select(undefined);setLimit(4);}}/>
      </label>
    </div>
    <div className="qr-record-types" role="group" aria-label="记录类型">
      {types.map(type=><button type="button" key={type} aria-pressed={active===type}
        onClick={()=>{select(type);setLimit(4);}}>
        {recordTypes[type][0]}<b>{records[type].length} {recordTypes[type][1]}</b>
      </button>)}
    </div>
    {active==='all' && shown.length>0 && <p>进展逐条列出，同一天内同一篇笔记的修订合并显示。</p>}
    {shown.length ? <ol>{shown.slice(0,limit).map(group=><RecordRow key={group.id} type={active} group={group} open={open}/>)}</ol>
      : <p role="status">{query?'没有匹配的记录':'该日期范围内没有'+recordTypes[active][0]}</p>}
    {shown.length>4 && <div className="qr-record-more">
      {shown.length>limit && <button type="button" onClick={()=>setLimit(limit+30)}>查看更多（剩余 {shown.length-limit}）<Icon name="chevron-down" size={13}/></button>}
      {limit>4 && <button type="button" onClick={()=>setLimit(4)}>收起记录</button>}
    </div>}
  </section>;
}
