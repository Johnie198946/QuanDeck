import type {CSSProperties} from 'react';
import {intensity, weekdays, type ReportOverview} from '../../data/reportOverview';
import {Icon} from '../ui/Icon';
import type {OpenEvidence} from './ReportClaim';
import scenes from '../../assets/work-report-scenes.webp?inline';
import './report-landscape.css';

type Props = {view: ReportOverview; open: OpenEvidence};
type Day = Extract<ReportOverview, {period: 'day'}>;
type Calendar = Exclude<ReportOverview, Day>;

function TopicRing({view, open}: {view: Day; open: OpenEvidence}) {
  return <div className="qr-landscape-day">
    <div className="qr-landscape-ring" aria-hidden="true">
      <svg viewBox="0 0 100 100">
        {view.slices.map(slice => <circle key={slice.key} cx="50" cy="50" r="43" pathLength="100" fill="none"
          stroke={'var(--qr-' + slice.color + ')'} strokeWidth="10" strokeDasharray={slice.width + ' 100'} strokeDashoffset={-slice.offset}/>)}
      </svg>
      <strong>{view.total}</strong><span>条要点</span>
    </div>
    <div className="qr-landscape-key" data-single={view.slices.length <= 3}>
      {view.slices.map(slice => <button key={slice.key} type="button" onClick={event => open(slice.rows, event.currentTarget)}
        aria-label={slice.label + ' ' + slice.value + ' 条要点，查看依据'}>
        <i style={{backgroundColor:'var(--qr-' + slice.color + ')'}}/>{slice.label}<b>{slice.value}</b>
        <Icon name="chevron-right" size={12}/>
      </button>)}
    </div>
  </div>;
}

function ActivityCalendar({view, open}: {view: Calendar; open: OpenEvidence}) {
  const week = view.period === 'week';
  return <div className={week ? 'qr-landscape-week' : 'qr-landscape-month'} aria-label="逐日推进任务数" role="group">
    {!week && weekdays.map(label => <small key={label}>{label}</small>)}
    {view.days.map(({date, count, label, future, rows}, i) => {
      const style = week ? {'--bar-height': 100 * count / view.max + '%'} as CSSProperties :
        i === 0 ? {gridColumnStart:view.offset + 1} : undefined;
      const body = week ? <><span className="qr-landscape-bar"><b>{future ? '–' : count}</b></span>
        <small>周{weekdays[i]}</small></> : <>{Number(date.slice(-2))}</>;
      const props = {style, className:'qr-landscape-point', title:label, 'data-level':future ? 'later' : intensity(count)};
      return rows.length ? <button key={date} type="button" {...props} aria-label={label + '，查看依据'}
        onClick={event => open(rows, event.currentTarget)}>{body}</button> :
        <span key={date} {...props} role="img" aria-label={label}>{body}</span>;
    })}
  </div>;
}

export function ReportLandscape({view, open}: Props) {
  const {period} = view;
  const day = period === 'day', week = period === 'week';
  const focus = day && view.slices.find(s => s.key === 'attention');
  const heading = day ? '日报要点' : week ? '本周项目任务进展' : '本月项目任务进展';
  return <section className="qr-landscape" aria-label={heading} data-empty={!view.total}>
    <div className="qr-landscape-lead">
      <div className="qr-landscape-kicker"><Icon name={day ? 'pencil' : week ? 'chart' : 'calendar'} size={15}/>{heading}</div>
      {view.total ? day ? <>
        <h2>{focus
          ? <>有 <em>{focus.value}</em> 条需要跟进</>
          : <>整理出 <em>{view.total}</em> 条要点</>}</h2>
        <p>按选中条目统计，点图例查看依据</p>
      </> : <>
        <h2><em>{view.total}</em> 项任务有进展</h2>
        <p>{view.projects} 个项目 · {view.active} 天有进展</p>
        {!week && <div className="qr-landscape-scale" aria-label="每天推进的任务数">
          {['1 项', '2–4 项', '5 项以上'].map((label, i) => <span key={label}><i data-level={i+1}/>{label}</span>)}
        </div>}
      </> : <>
        <h2>{day ? '还没有可统计的要点' : '暂无项目任务推进记录'}</h2>
        <p>{day ? '记录进展或决定后，在这里查看分布。' : '记录项目进展、提交成果后，在这里查看变化。'}</p>
      </>}
    </div>
    {!!view.total && (day ? <TopicRing view={view} open={open}/> : <ActivityCalendar view={view} open={open}/>)}
    <div className="qr-landscape-art" aria-hidden="true"><img src={scenes} alt="" decoding="async"/></div>
  </section>;
}
