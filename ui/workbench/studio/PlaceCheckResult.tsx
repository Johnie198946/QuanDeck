import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import {useReducedEffects} from '../../../src/components/ui/useReducedEffects';
import {findingSource,findingStatus,findingSummary,type Finding} from '../../../src/data/tripRecheck';
import {placeCheck} from '../../../src/data/projections/placeCheck';
import type {StudioTurn} from '../../../src/data/travelStudio';
import {CheckDial} from './CheckDial';
import './place-check.css';

const symbols:Record<string,IconName>={'地址':'map-pin','费用':'shopping-bag','预约':'calendar','营业时间':'clock'};

// Only combine citations when every displayed fact for this place points to
// the very same validated source. Otherwise keep each link next to its value.
export function MatchingPlaces({turn,rows}:{turn:StudioTurn;rows:Finding[]}){
  return <ul className="qds-report-matches" aria-label="一致项目">
    {Array.from(new Set(rows.map(f=>f.key)),key=>{
      const group=rows.filter(f=>f.key===key);
      const sources=group.map(f=>findingSource(turn,f));
      const shared=sources.every(s=>s===sources[0])&&sources[0];
      return <li key={key}>
        <b>{group[0].name}</b>
        <dl>{group.map((f,i)=>{
          const source=sources[i];
          return <div key={f.field} data-status="same">
            <dt>{f.field}</dt><dd>{f.value}
              {source&&!shared&&<a href={source[2]} target="_blank" rel="noreferrer" title={source[1]}
                aria-label={f.name+f.field+'来源 · '+source[1]}><Icon name="external" size={12}/></a>}
            </dd>
          </div>;
        })}</dl>
        {shared&&<a href={shared[2]} target="_blank" rel="noreferrer" title={shared[1]}
          aria-label={group[0].name+group.map(f=>f.field).join('、')+'来源 · '+shared[1]}>来源<Icon name="external" size={12}/></a>}
      </li>;
    })}
  </ul>;
}

export function PlaceCheckWait({text,names,compact}:{text:string;names:string[];compact:boolean}){
  return <div className="qds-place-wait" role="status" data-compact={compact||undefined}>
    <CheckDial waiting/>
    <div><b>{text}</b>{!compact&&<span title={names.join('、')}>{names.join('、')}</span>}</div>
    {!compact&&<div className="qds-wait-scope">营业时间 · 费用 · 预约 · 地址</div>}
  </div>;
}

function Change({row,clock}:{row:Finding;clock:boolean}){
  const status=findingStatus(row);
  const before=status==='same'?row.record:row.before;
  const label=status==='same'||row.record===undefined?'原记录':'上次核对';
  const canRoll=clock&&row.before.length===row.value.length;
  return <span className="qds-check-lead" data-time={clock||undefined} data-status={status}>
    {status!=='new'&&<span className="qds-report-old">{label} {before||'为空'}</span>}
    {status==='different'&&<span className="qds-report-arrow" aria-hidden="true">→</span>}
    <span className="qds-report-new">
      {status!=='new'&&<span>本次 </span>}
      <strong>{canRoll?<><span className="qd-sr-only">{row.value}</span><span aria-hidden="true">
        {Array.from(row.value,(c,i)=>/\d/.test(c)&&row.before[i]!==c?
          <span className="qds-roll" key={i}><span data-before={row.before[i]}>{c}</span></span>:c)}
      </span></>:row.value}</strong>
    </span>
  </span>;
}

type ReportProps={turn:StudioTurn;first?:Finding;previous:boolean;date:ReactNode;reply:()=>void;read:()=>void;children:ReactNode};

export function PlaceCheckResult({turn,first,previous,date,reply,read,children}:ReportProps){
  const {tone,title,detail,source,shift}=placeCheck(turn,first);
  const icon=tone==='same'?'check':tone==='pending'?'help-circle':symbols[first?.field??''];
  const reduced=useReducedEffects();
  const root=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(reduced)root.current?.removeAttribute('data-arrived');
  },[reduced]);
  const dial=<CheckDial shift={shift} icon={icon}/>;
  const summary=findingSummary(turn.findings??[]);
  return <section ref={root} className="qds-place-report" aria-label="地点核对结果" data-tone={tone}
    onAnimationEnd={event=>{
      if(event.animationName==='qds-dial-fly')event.currentTarget.removeAttribute('data-arrived');
    }}>
    <div className="qds-report-face">
      {shift&&!reduced?<button type="button" className="qds-report-play" aria-label="回放时间变化" title="回放时间变化"
        onClick={()=>root.current?.setAttribute('data-arrived','replay')}>{dial}</button>:dial}
      <div className="qds-report-content" role="status">
        <div className="qds-report-heading">
          {previous&&<small>上次结果</small>}
          {first&&<b>{first.name}</b>}
          <span>{title}</span>
        </div>
        {first?<Change row={first} clock={!!shift}/>:<span className="qds-report-detail">{detail}</span>}
      </div>
      {source&&first&&<a className="qds-report-source" href={source[2]} target="_blank" rel="noreferrer"
        title={source[1]||'查看来源'} aria-label={first.name+first.field+'来源 · '+(source[1]||'查看来源')} onClick={read}>
        <span>{source[1]||'查看原文'}</span><Icon name="external" size={13}/>
      </a>}
    </div>
    <details className="qds-report-fold" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open)read()}}>
      <summary>
        <span>{summary}</span><Icon name="chevron-down" size={14}/>
        <span className="qds-report-safe">行程未改动</span>
      </summary>
      <div className="qds-report-rows">{children}</div>
    </details>
    <button type="button" className="qds-text qds-report-reply" title="查看核对回复" aria-label="查看核对回复"
      onClick={reply}>{date}<Icon name="message" size={15}/></button>
  </section>;
}
